import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { gitRefFS, locateProject, workingTreeFS } from '../src/fs.js';
import { VERSION } from '../src/run.js';
import { BIN, FIXTURE, cli, commitAll, git, node, repo, tmpDir, write } from './helpers.js';

const P = 'Always use TypeScript strict mode and never use default exports, because named exports keep refactors safe across the monorepo.';

test('--version and --help', async () => {
  assert.equal((await cli(['--version'])).out.trim(), VERSION);
  assert.equal(VERSION, JSON.parse(fs.readFileSync(path.join(FIXTURE, '..', '..', '..', 'package.json'), 'utf8')).version);
  const help = await cli(['-h']);
  assert.equal(help.code, 0);
  for (const word of ['check', 'diff', 'init', '--budget', '--max-increase', '--user']) assert.ok(help.out.includes(word), word);
});

test('the bin script runs', () => {
  const r = node(BIN, { args: ['--version'] });
  assert.equal(r.code, 0);
  assert.equal(r.out.trim(), VERSION);
});

test('usage mistakes exit 2 with a plain message', async () => {
  for (const args of [['--nope'], ['--budget'], ['--budget', 'many'], ['--json', '--md'], ['check', 'a', 'b'], ['--agent', 'gemini', FIXTURE], [path.join(FIXTURE, 'does-not-exist')]]) {
    const r = await cli(args);
    assert.equal(r.code, 2, args.join(' '));
    assert.match(r.err, /^baseload: /);
    assert.equal(r.out, '');
  }
});

test('report: the fixture project, every agent and every finding', async () => {
  const r = await cli([FIXTURE]);
  assert.equal(r.code, 0);
  for (const line of ['Claude Code', 'Codex', 'Cursor', 'GitHub Copilot', 'imported by CLAUDE.md', 'Heaviest sections', '@docs/missing-guide.md does not point to a file', '2 MCP servers', 'No budget set']) assert.ok(r.out.includes(line), line);
  assert.ok(!/\u001b\[/.test(r.out), 'no colour codes when not a terminal');
  assert.ok(!/[^\x00-\x7F]/.test(r.out), 'ASCII only');
});

test('report --json has stable fields and no file contents', async () => {
  const r = await cli([FIXTURE, '--json']);
  const j = JSON.parse(r.out);
  assert.equal(j.baseload, VERSION);
  assert.deepEqual(j.agents.map((a) => a.id), ['claude-code', 'codex', 'cursor', 'copilot']);
  const claude = j.agents[0];
  assert.equal(claude.always, claude.entries.filter((e) => e.load === 'always').reduce((s, e) => s + e.tokens, 0));
  assert.deepEqual(Object.keys(claude.entries[0]).sort(), ['bytes', 'lines', 'load', 'part', 'path', 'reason', 'scope', 'tokens', 'via']);
  assert.ok(j.findings.some((f) => f.id === 'broken-import' && f.line === 7));
  assert.equal(j.ok, false);
  assert.ok(!r.out.includes('Monorepo for the Acme storefront'));
});

test('report --agent narrows, --all lists on-demand files, --md is a table', async () => {
  const one = await cli([FIXTURE, '--agent', 'codex']);
  assert.ok(one.out.includes('Codex') && !one.out.includes('Cursor'));
  const all = await cli([FIXTURE, '--agent', 'claude-code', '--all']);
  assert.ok(all.out.includes('path-scoped rule, loads with matching files [packages/web/**/*.tsx, packages/web/**/*.css]'));
  const md = await cli([FIXTURE, '--md']);
  assert.ok(md.out.startsWith('<!-- baseload-report -->'));
  assert.ok(md.out.includes('| Agent | Always loaded | On demand | Budget | |'));
});

test('report with nothing to find says so and exits 0', async () => {
  const dir = tmpDir();
  write(dir, { 'README.md': 'hello' });
  const r = await cli([dir]);
  assert.equal(r.code, 0);
  assert.ok(r.out.includes('No agent instruction files found'));
});

test('check: budgets and errors decide the exit code', async () => {
  const dir = tmpDir();
  write(dir, { 'CLAUDE.md': `${P}\n`.repeat(40) });
  assert.equal((await cli(['check', dir])).code, 0);
  assert.equal((await cli(['check', dir, '--budget', '100000'])).code, 0);
  const over = await cli(['check', dir, '--budget', '200']);
  assert.equal(over.code, 1);
  assert.match(over.out, /over budget {2}Claude Code: [\d,]+ tokens always loaded, budget 200/);

  write(dir, { '.baseload.json': JSON.stringify({ budget: { 'claude-code': 300 } }) });
  assert.equal((await cli(['check', dir])).code, 1);
  write(dir, { '.baseload.json': JSON.stringify({ budget: { 'claude-code': 90000 } }) });
  assert.equal((await cli(['check', dir])).code, 0);

  write(dir, { 'CLAUDE.md': '@docs/gone.md' });
  const broken = await cli(['check', dir]);
  assert.equal(broken.code, 1);
  assert.ok(broken.out.includes('CLAUDE.md:1: @docs/gone.md does not point to a file'));
});

test('check: a broken settings file stops the run instead of passing it', async () => {
  const dir = tmpDir();
  write(dir, { 'CLAUDE.md': P, '.baseload.json': '{ "budget": 10, }' });
  const r = await cli(['check', dir]);
  assert.equal(r.code, 2);
  assert.match(r.err, /\.baseload\.json is not valid JSON/);
});

test('init: writes budgets once, keeps existing files, adds the workflow on request', async () => {
  const dir = tmpDir();
  write(dir, { 'CLAUDE.md': `${P}\n`.repeat(40), 'AGENTS.md': P });
  const first = await cli(['init', dir, '--workflow']);
  assert.equal(first.code, 0);
  const cfg = JSON.parse(fs.readFileSync(path.join(dir, '.baseload.json'), 'utf8'));
  assert.deepEqual(Object.keys(cfg.budget), ['claude-code', 'codex']);
  assert.equal(cfg.maxIncrease, 500);
  assert.ok(cfg.$schema.endsWith('baseload.schema.json'));
  const wf = fs.readFileSync(path.join(dir, '.github/workflows/baseload.yml'), 'utf8');
  assert.ok(wf.includes(`aijacob/baseload@v${VERSION}`) && wf.includes('pull-requests: write'));
  assert.equal((await cli(['check', dir])).code, 0);

  fs.writeFileSync(path.join(dir, '.baseload.json'), '{"budget": 1}');
  const second = await cli(['init', dir]);
  assert.ok(second.out.includes('kept  .baseload.json'));
  assert.equal(fs.readFileSync(path.join(dir, '.baseload.json'), 'utf8'), '{"budget": 1}');
  await cli(['init', dir, '--force']);
  assert.ok(JSON.parse(fs.readFileSync(path.join(dir, '.baseload.json'), 'utf8')).budget['claude-code'] > 1);

  const withSkill = await cli(['init', dir, '--skill']);
  assert.ok(withSkill.out.includes('wrote .claude/skills/baseload/SKILL.md'));
  assert.equal(fs.readFileSync(path.join(dir, '.claude/skills/baseload/SKILL.md'), 'utf8'), fs.readFileSync(path.join(FIXTURE, '..', '..', '..', 'skills/baseload/SKILL.md'), 'utf8'));
  const after = JSON.parse((await cli([dir, '--json', '--agent', 'claude-code'])).out);
  assert.ok(after.agents[0].entries.some((e) => e.path === '.claude/skills/baseload/SKILL.md' && e.part === 'listing' && e.load === 'always' && e.tokens < 80));

  const empty = tmpDir();
  const none = await cli(['init', empty]);
  assert.equal(none.code, 0);
  assert.ok(!fs.existsSync(path.join(empty, '.baseload.json')));
});

test('git: a ref reads the committed files, not the working tree', async () => {
  const dir = repo({ 'CLAUDE.md': P, 'docs/a.md': P });
  write(dir, { 'CLAUDE.md': `${P}\n\n@docs/a.md\n\n${P} More.` });
  const head = JSON.parse((await cli([dir, '--json', '--ref', 'HEAD'])).out);
  const tree = JSON.parse((await cli([dir, '--json'])).out);
  assert.equal(head.source, 'HEAD');
  assert.equal(head.agents[0].entries.length, 1);
  assert.equal(tree.agents[0].entries.length, 2);
  assert.ok(tree.agents[0].always > head.agents[0].always);
  const bad = await cli([dir, '--ref', 'no-such-branch']);
  assert.equal(bad.code, 2);
  assert.match(bad.err, /cannot find git ref "no-such-branch"/);
});

test('git: running in a subdirectory starts the agent there', async () => {
  const dir = repo({ 'CLAUDE.md': P, 'packages/api/CLAUDE.md': P, 'packages/web/CLAUDE.md': P });
  const p = locateProject(path.join(dir, 'packages', 'api'));
  assert.equal(p.root, dir);
  assert.equal(p.from, 'packages/api');
  const j = JSON.parse((await cli(['--json'], { cwd: path.join(dir, 'packages', 'api') })).out);
  assert.equal(j.from, 'packages/api');
  assert.deepEqual(j.agents[0].entries.map((e) => [e.path, e.load]), [
    ['CLAUDE.md', 'always'],
    ['packages/api/CLAUDE.md', 'always'],
  ]);
  const fromRoot = JSON.parse((await cli(['--json', '--from', '.'], { cwd: path.join(dir, 'packages', 'api') })).out);
  assert.equal(fromRoot.agents[0].entries.filter((e) => e.load === 'always').length, 1);
});

test('a directory named on the command line is the project root, even inside a repository', async () => {
  const dir = repo({ 'CLAUDE.md': P, '.baseload.json': JSON.stringify({ ignore: ['examples/'] }), 'examples/shop/CLAUDE.md': `${P} Shop.`, 'examples/shop/AGENTS.md': P });
  const fromRoot = JSON.parse((await cli([dir, '--json'])).out);
  assert.deepEqual(fromRoot.agents[0].entries.map((e) => e.path), ['CLAUDE.md']);
  const example = JSON.parse((await cli([path.join(dir, 'examples', 'shop'), '--json'])).out);
  assert.equal(example.from, '');
  assert.deepEqual(example.agents[0].entries.map((e) => e.path), ['CLAUDE.md']);
  assert.notEqual(example.agents[0].always, fromRoot.agents[0].always);
  const atRef = JSON.parse((await cli([path.join(dir, 'examples', 'shop'), '--json', '--ref', 'HEAD'])).out);
  assert.equal(atRef.agents[0].always, example.agents[0].always);
});

test('git: symlinks resolve the same way in the working tree and in a ref', { skip: process.platform === 'win32' }, async () => {
  const dir = repo({ 'AGENTS.md': P });
  fs.symlinkSync('AGENTS.md', path.join(dir, 'CLAUDE.md'));
  commitAll(dir, 'link');
  for (const view of [workingTreeFS(dir), gitRefFS(dir, 'HEAD')]) {
    assert.equal(view.canonical('CLAUDE.md'), 'AGENTS.md');
    assert.equal(view.read('CLAUDE.md'), P);
    assert.ok(view.isFile('CLAUDE.md'));
  }
  const j = JSON.parse((await cli([dir, '--json', '--ref', 'HEAD', '--agent', 'claude-code'])).out);
  assert.equal(j.agents[0].entries.length, 1);
});

test('git: a linked skills folder is followed the same way in both views', { skip: process.platform === 'win32' }, async () => {
  const dir = repo({
    'CLAUDE.md': P,
    'shared/skills/deploy/SKILL.md': `---\ndescription: Ship the app.\n---\n${P}`,
    'shared/skills/deploy/notes.md': P,
    'shared/rules/style.md': P,
  });
  fs.mkdirSync(path.join(dir, '.claude'));
  fs.symlinkSync('../shared/skills', path.join(dir, '.claude', 'skills'));
  fs.symlinkSync('../shared/rules', path.join(dir, '.claude', 'rules'));
  commitAll(dir, 'links');
  const want = ['.claude/rules/style.md', '.claude/skills/deploy/SKILL.md', '.claude/skills/deploy/notes.md'];
  for (const view of [workingTreeFS(dir), gitRefFS(dir, 'HEAD')]) {
    const listed = view.list().filter((f) => f.startsWith('.claude/'));
    assert.deepEqual(listed, want, view.label);
    assert.equal(view.canonical('.claude/skills/deploy/SKILL.md'), 'shared/skills/deploy/SKILL.md');
  }
  const d = JSON.parse((await cli(['diff', 'HEAD', '--json'], { cwd: dir })).out);
  assert.equal(d.agents[0].delta, 0);
  assert.equal(d.agents[0].changes.length, 0);
  assert.ok(d.agents[0].after > 40);
});

test('git: build output and dependencies are not scanned', () => {
  const dir = repo({ 'CLAUDE.md': P, 'node_modules/pkg/CLAUDE.md': P, 'dist/AGENTS.md': P, 'src/AGENTS.md': P });
  for (const view of [workingTreeFS(dir), gitRefFS(dir, 'HEAD')]) assert.deepEqual(view.list(), ['CLAUDE.md', 'src/AGENTS.md']);
});

test('diff: reports growth against a ref and gates on it', async () => {
  const dir = repo({ 'CLAUDE.md': P, '.claude/rules/a.md': P });
  const same = await cli(['diff', 'HEAD'], { cwd: dir });
  assert.equal(same.code, 0);
  assert.ok(same.out.includes('Always-loaded context is unchanged.'));

  write(dir, { 'CLAUDE.md': `${P}\n`.repeat(30), '.claude/rules/b.md': P });
  const grew = await cli(['diff', 'HEAD', '--json'], { cwd: dir });
  const j = JSON.parse(grew.out);
  assert.equal(grew.code, 0);
  assert.ok(j.agents[0].delta > 500);
  assert.deepEqual(j.agents[0].changes.map((c) => [c.path, c.status]), [
    ['CLAUDE.md', 'changed'],
    ['.claude/rules/b.md', 'added'],
  ]);

  const gated = await cli(['diff', 'HEAD', '--max-increase', '300'], { cwd: dir });
  assert.equal(gated.code, 1);
  assert.match(gated.out, /too big {2}Claude Code grew by [\d,]+ tokens, more than the 300 allowed/);

  write(dir, { '.baseload.json': JSON.stringify({ maxIncrease: 100 }) });
  assert.equal((await cli(['diff', 'HEAD'], { cwd: dir })).code, 1);
  assert.equal((await cli(['diff', 'HEAD', '--max-increase', '100000'], { cwd: dir })).code, 0);

  const md = await cli(['diff', 'HEAD', '--md', '--max-increase', '100000'], { cwd: dir });
  assert.ok(md.out.includes('This change adds to what agents load before the first prompt.'));
  assert.match(md.out, /\| Claude Code \| [\d,]+ \| [\d,]+ \| \*\*\+[\d,]+\*\* \|/);
});

test('diff: only findings the change introduced are called new', async () => {
  const dup = `${P}\n\n${P}`;
  const dir = repo({ 'CLAUDE.md': dup, '.claude/rules/a.md': P });
  write(dir, { '.claude/rules/b.md': '@docs/gone.md' });
  const j = JSON.parse((await cli(['diff', 'HEAD', '--json'], { cwd: dir })).out);
  assert.deepEqual(j.report.findings.map((f) => f.id).sort(), ['broken-import', 'duplicate']);
  assert.deepEqual(j.newFindings.map((f) => f.id), ['broken-import']);
  const md = (await cli(['diff', 'HEAD', '--md'], { cwd: dir })).out;
  assert.ok(md.includes('@docs/gone.md does not point to a file'));
  assert.ok(!md.includes('more than once'));
  const text = (await cli(['diff', 'HEAD'], { cwd: dir })).out;
  assert.ok(text.includes('New findings') && text.includes('@docs/gone.md'));
});

test('diff: picks the default branch, uses the merge base, and needs git', async () => {
  const dir = repo({ 'CLAUDE.md': P });
  git(dir, 'checkout', '-q', '-b', 'feature');
  write(dir, { 'CLAUDE.md': `${P}\n\n${P} Extra.` });
  commitAll(dir, 'feature work');
  // main moves on after the branch point; that growth is not this branch's doing.
  git(dir, 'checkout', '-q', 'main');
  write(dir, { 'AGENTS.md': `${P}\n`.repeat(50) });
  commitAll(dir, 'main moves');
  git(dir, 'checkout', '-q', 'feature');

  const r = await cli(['diff', '--json'], { cwd: dir });
  const j = JSON.parse(r.out);
  assert.match(j.base, /^main \([0-9a-f]{7,}\)$/);
  assert.deepEqual(j.agents.map((a) => a.id), ['claude-code']);
  assert.ok(j.agents[0].delta > 0);

  const plain = tmpDir();
  write(plain, { 'CLAUDE.md': P });
  const no = await cli(['diff'], { cwd: plain });
  assert.equal(no.code, 2);
  assert.match(no.err, /needs a git repository/);
});
