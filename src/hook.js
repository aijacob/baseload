// Logic behind the Claude Code PostToolUse hook. After an edit to an
// instruction file it says something only when there is something to act
// on: a budget is broken, the edited file has a problem, or the session has
// added a lot to what loads at every start. Otherwise it stays silent.

import fs from 'node:fs';
import path from 'node:path';
import { locateProject, gitTry } from './fs.js';
import { analyze, compare } from './run.js';
import { fmt } from './tokens.js';

const INSTRUCTION = [
  /(^|\/)(CLAUDE(\.local)?\.md|AGENTS(\.override)?\.md|\.cursorrules|\.baseload\.json)$/,
  /(^|\/)\.claude\/(rules|skills|agents|commands)\//,
  /(^|\/)\.cursor\/rules\//,
  /^\.github\/(copilot-instructions\.md$|instructions\/)/,
];

/** Growth since the last commit that is worth a note when no budget is set. */
export const DEFAULT_NUDGE = 400;

/**
 * @param {{ cwd?: string, tool_input?: { file_path?: string, path?: string } }} input  hook stdin
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {string|null} text for Claude, or null to stay silent
 */
export function hookMessage(input, env = process.env) {
  if ((env.BASELOAD_HOOK || '').toLowerCase() === 'off') return null;
  const file = input && input.tool_input && (input.tool_input.file_path || input.tool_input.path);
  if (!file || typeof file !== 'string') return null;
  const cwd = (input && input.cwd) || process.cwd();
  const project = locateProject(cwd);
  let abs = path.resolve(cwd, file);
  try {
    abs = fs.realpathSync.native(abs);
  } catch {
    /* a file that is gone keeps its given path */
  }
  const rel = path.relative(project.root, abs).split(path.sep).join('/');
  if (rel.startsWith('..') || path.isAbsolute(rel)) return null;

  const looksRelevant = INSTRUCTION.some((re) => re.test(rel));
  if (!looksRelevant && !/\.(md|mdc|txt)$/i.test(rel)) return null;

  const report = analyze({ root: project.root, from: project.from });
  if (!report.agents.length) return null;
  const loaded = report.agents.some((a) => a.entries.some((e) => e.load === 'always' && e.path === rel));
  if (!looksRelevant && !loaded) return null;

  const parts = [];

  const over = report.budget.rows.filter((r) => r.over);
  for (const r of over)
    parts.push(`${r.label} now loads ${fmt(r.always)} tokens before the first prompt, ${fmt(r.over)} over the ${fmt(r.budget)} budget in .baseload.json.`);

  let grew = [];
  if (project.isGit && gitTry(project.root, ['rev-parse', '--verify', '--quiet', 'HEAD^{commit}'])) {
    try {
      const d = compare({ root: project.root, from: project.from, base: 'HEAD', mergeBase: false, config: report.config });
      const limit = report.config.maxIncrease != null ? report.config.maxIncrease : DEFAULT_NUDGE;
      grew = d.agents.filter((a) => a.delta > limit);
      for (const a of grew)
        if (!over.some((r) => r.id === a.id))
          parts.push(`Edits since the last commit add ${fmt(a.delta)} tokens to what ${a.label} loads at the start of every session (now ${fmt(a.after)}).`);
    } catch {
      /* no usable HEAD, skip the comparison */
    }
  }

  for (const f of report.findings) {
    if (f.path !== rel || f.level === 'info') continue;
    parts.push(f.message);
  }

  if (!parts.length) return null;
  const advice =
    over.length || grew.length
      ? ' Keep only what every session needs in always-loaded files. Move step-by-step procedures into a skill and area-specific notes into a path-scoped rule, then run `npx @aijacob/baseload` to confirm the number went down.'
      : '';
  return `baseload: ${parts.join(' ')}${advice}`;
}
