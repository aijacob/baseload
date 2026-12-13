// Command line entry. Returns the exit code: 0 fine, 1 over budget or
// errors found, 2 bad usage or settings.

import fs from 'node:fs';
import path from 'node:path';
import { locateProject } from './fs.js';
import { init } from './init.js';
import { renderDiffMd, renderReportMd } from './report/markdown.js';
import { renderCheck, renderDiff, renderReport } from './report/text.js';
import { VERSION, analyze, compare, defaultBaseRef } from './run.js';
import { fmt } from './tokens.js';

const HELP = `baseload ${VERSION}
Know what every agent session costs before you type a word.

Usage
  baseload [dir]              what each agent loads at the start of a session
  baseload check [dir]        exit 1 when over budget or when an error is found
  baseload diff [base-ref]    what your changes add, compared with a git ref
  baseload init [dir]         write .baseload.json with budgets from today's numbers
  baseload mcp                MCP server on stdio (measure_context, diff_context, estimate_tokens)

  Without [dir], the project is the git repository you are in and the agent
  is assumed to start in the current directory. With [dir], that directory
  is the project root.

Options
  --agent <id>        only this agent: claude-code, codex, cursor, copilot (repeatable)
  --from <dir>        directory the agent starts in (default: where you run baseload)
  --ref <git-ref>     read files from a git ref instead of the working tree
  --user              include your own ~/.claude and ~/.codex files
  --budget <tokens>   one budget for every agent, overrides .baseload.json
  --max-increase <n>  diff: fail when an agent grows by more than n tokens
  --all               list every file, including the ones loaded on demand
  --top <n>           how many sections to list (default 8)
  --json              machine-readable output
  --md                Markdown output, for job summaries and pull request comments
  --cwd <dir>         run as if started in this directory
  --workflow          init: also write .github/workflows/baseload.yml
  --skill             init: also copy the skill into .claude/skills/baseload
  --force             init: overwrite existing files
  --no-color          plain output
  -h, --help          show this help
  -v, --version       show the version

Docs: https://github.com/aijacob/baseload
`;

const COMMANDS = new Set(['report', 'check', 'diff', 'init', 'mcp']);
const VALUE_FLAGS = new Set(['--agent', '--from', '--ref', '--budget', '--max-increase', '--top', '--cwd']);
const BOOL_FLAGS = new Set(['--user', '--all', '--json', '--md', '--workflow', '--skill', '--force', '--no-color', '--help', '--version']);

class Usage extends Error {}

function parseArgs(argv) {
  const o = { command: null, positional: [], agents: [], flags: {} };
  for (let i = 0; i < argv.length; i++) {
    let a = argv[i];
    if (a === '-h') a = '--help';
    if (a === '-v') a = '--version';
    if (a.startsWith('--')) {
      let value;
      const eq = a.indexOf('=');
      if (eq !== -1) {
        value = a.slice(eq + 1);
        a = a.slice(0, eq);
      }
      if (VALUE_FLAGS.has(a)) {
        if (value === undefined) value = argv[++i];
        if (value === undefined || value === '') throw new Usage(`${a} needs a value`);
        if (a === '--agent') o.agents.push(...value.split(',').map((s) => s.trim()).filter(Boolean));
        else o.flags[a.slice(2)] = value;
      } else if (BOOL_FLAGS.has(a)) {
        if (value !== undefined) throw new Usage(`${a} does not take a value`);
        o.flags[a.slice(2)] = true;
      } else throw new Usage(`unknown option ${a}`);
    } else if (a.startsWith('-') && a.length > 1) {
      throw new Usage(`unknown option ${a}`);
    } else if (!o.command && !o.positional.length && COMMANDS.has(a)) o.command = a;
    else o.positional.push(a);
  }
  if (!o.command) o.command = 'report';
  return o;
}

function number(flags, name) {
  if (flags[name] === undefined) return null;
  const n = Number(String(flags[name]).replace(/[,_]/g, ''));
  if (!Number.isFinite(n) || n < 0) throw new Usage(`--${name} must be a number of tokens`);
  return Math.round(n);
}

/**
 * @param {string[]} argv
 * @param {{ stdout?: (s: string) => void, stderr?: (s: string) => void, cwd?: string, env?: NodeJS.ProcessEnv, isTTY?: boolean }} [io]
 * @returns {number}
 */
export function run(argv, io = {}) {
  const out = io.stdout || ((s) => process.stdout.write(s));
  const err = io.stderr || ((s) => process.stderr.write(s));
  const env = io.env || process.env;

  let args;
  try {
    args = parseArgs(argv);
    if (args.flags.help) {
      out(HELP);
      return 0;
    }
    if (args.flags.version) {
      out(`${VERSION}\n`);
      return 0;
    }
    if (args.command === 'mcp') {
      out('baseload mcp starts an MCP server on stdio. Add it to your MCP client, for example:\n  claude mcp add baseload -- npx -y @aijacob/baseload mcp\n');
      return 0;
    }
    if (args.flags.json && args.flags.md) throw new Usage('pick one of --json and --md');

    const wantsColor = env.FORCE_COLOR && env.FORCE_COLOR !== '0' ? true : (io.isTTY ?? !!process.stdout.isTTY);
    const color = !args.flags['no-color'] && !env.NO_COLOR && !args.flags.json && !args.flags.md && wantsColor;
    const dirArg = args.command === 'diff' ? null : args.positional[0];
    const extra = args.positional.slice(1);
    if (extra.length) throw new Usage(`unexpected argument "${extra[0]}"`);

    const startCwd = path.resolve(io.cwd || process.cwd(), args.flags.cwd || '.', dirArg || '.');
    if (!fs.existsSync(startCwd) || !fs.statSync(startCwd).isDirectory()) throw new Usage(`not a directory: ${startCwd}`);
    // A directory named on the command line is the project root, as given.
    // Without one, the root is the git repository around the current
    // directory and the agent is assumed to start where you are.
    const project = dirArg
      ? { root: fs.realpathSync.native(startCwd), from: '', isGit: locateProject(startCwd).isGit }
      : locateProject(startCwd);
    const common = {
      root: project.root,
      from: args.flags.from !== undefined ? args.flags.from : project.from,
      agents: args.agents.length ? args.agents : null,
      user: !!args.flags.user,
      budget: number(args.flags, 'budget'),
      top: number(args.flags, 'top') ?? undefined,
    };

    if (args.command === 'diff') {
      if (!project.isGit) throw new Usage('baseload diff needs a git repository');
      const base = args.positional[0] || defaultBaseRef(project.root, env);
      if (!base) throw new Usage('no base ref found. Pass one, for example: baseload diff origin/main');
      const d = compare({ ...common, base, headRef: args.flags.ref || null, maxIncrease: number(args.flags, 'max-increase') });
      if (args.flags.json) out(`${JSON.stringify(d, null, 2)}\n`);
      else if (args.flags.md) out(renderDiffMd(d));
      else out(renderDiff(d, { color }));
      return d.ok ? 0 : 1;
    }

    const report = analyze({ ...common, ref: args.flags.ref || null });

    if (args.command === 'init') {
      if (!report.agents.length && !args.flags.skill) {
        out('No agent instruction files found here, so there is nothing to budget yet.\n');
        return 0;
      }
      const res = init({
        root: project.root,
        report,
        workflow: !!args.flags.workflow,
        skill: !!args.flags.skill,
        force: !!args.flags.force,
        version: VERSION,
      });
      for (const f of res.wrote) out(`wrote ${f}\n`);
      for (const f of res.kept) out(`kept  ${f} (already there, use --force to replace it)\n`);
      if (res.wrote.includes('.baseload.json')) {
        out('\nBudgets, in always-loaded tokens (today plus 10%):\n');
        for (const a of report.agents) out(`  ${a.label}: ${fmt(res.budget[a.id])} (now ${fmt(a.always)})\n`);
      }
      out('\nNext: `baseload check` in CI, or the GitHub Action for a comment on every pull request.\n');
      return 0;
    }

    if (args.flags.json) out(`${JSON.stringify(report, null, 2)}\n`);
    else if (args.flags.md) out(renderReportMd(report));
    else if (args.command === 'check') out(renderCheck(report, { color }));
    else out(renderReport(report, { color, all: !!args.flags.all }));

    if (args.command === 'check') return report.ok ? 0 : 1;
    return 0;
  } catch (e) {
    if (e instanceof Usage || e.code === 'USAGE' || e.code === 'CONFIG' || e.code === 'BAD_REF') {
      err(`baseload: ${e.message}\n`);
      if (e instanceof Usage) err('Run `baseload --help` for usage.\n');
      return 2;
    }
    throw e;
  }
}
