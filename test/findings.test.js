import assert from 'node:assert/strict';
import { test } from 'node:test';
import { evaluateBudget, suggestBudget } from '../src/budget.js';
import { ConfigError, loadConfig, validate } from '../src/config.js';
import { diffScans, increaseViolations } from '../src/diff.js';
import { collectFindings, heaviestSections } from '../src/findings.js';
import { memoryFS } from '../src/fs.js';
import { scan } from '../src/scan.js';

const P = 'Always use TypeScript strict mode and never use default exports, because named exports keep refactors safe across the monorepo.';
const run = (files, opts = {}) => scan({ fs: memoryFS(files), ...opts });
const ids = (fs) => fs.map((f) => f.id);

test('a clean project has no findings', () => {
  assert.deepEqual(collectFindings(run({ 'CLAUDE.md': P })), []);
});

test('broken imports and deep imports are errors with a location', () => {
  const f = collectFindings(run({ 'CLAUDE.md': 'intro\n\n@docs/gone.md' }));
  assert.equal(f[0].level, 'error');
  assert.equal(f[0].id, 'broken-import');
  assert.equal(f[0].path, 'CLAUDE.md');
  assert.equal(f[0].line, 3);
});

test('duplicates are priced and grouped by the files involved', () => {
  const r = run({ 'CLAUDE.md': `# A\n\n${P}\n\n@docs/style.md`, 'docs/style.md': `# Style\n\n${P}\n\nSecond paragraph that is unique to this file and long enough to be a block.` });
  const d = collectFindings(r).filter((f) => f.id === 'duplicate');
  assert.equal(d.length, 1);
  assert.equal(d[0].level, 'warn');
  assert.ok(d[0].tokens >= 20);
  assert.match(d[0].message, /1 block is repeated across CLAUDE\.md and docs\/style\.md/);
});

test('duplicates inside one file are found too, short lines are not flagged', () => {
  const r = run({ 'CLAUDE.md': `${P}\n\nUse pnpm.\n\n${P}\n\nUse pnpm.\n` });
  const d = collectFindings(r).filter((f) => f.id === 'duplicate');
  assert.equal(d.length, 1);
  assert.match(d[0].message, /1 block appears more than once in CLAUDE\.md/);
});

test('content that only loads on demand is never a duplicate', () => {
  const r = run({ 'CLAUDE.md': P, 'api/CLAUDE.md': P });
  assert.deepEqual(ids(collectFindings(r)), []);
});

test('the same finding from several agents is reported once', () => {
  const r = run({ 'AGENTS.md': `${P}\n\n${P}\n`, '.cursorrules': 'x'.repeat(40), '.github/copilot-instructions.md': 'Short and unrelated.' });
  const d = collectFindings(r).filter((f) => f.id === 'duplicate');
  assert.equal(d.length, 1);
  assert.deepEqual(d[0].agents.sort(), ['codex', 'copilot', 'cursor']);
});

test('long CLAUDE.md files are flagged against the documented 200 lines', () => {
  const body = Array.from({ length: 230 }, (_, i) => `- rule number ${i} about something specific`).join('\n');
  const long = collectFindings(run({ 'CLAUDE.md': body })).find((f) => f.id === 'long-file');
  assert.equal(long.level, 'warn');
  assert.match(long.message, /230 lines/);
  const ok = Array.from({ length: 150 }, (_, i) => `- rule number ${i}`).join('\n');
  assert.equal(collectFindings(run({ 'CLAUDE.md': ok })).find((f) => f.id === 'long-file'), undefined);
  // The limit is about CLAUDE.md, not about AGENTS.md read by Codex.
  assert.equal(collectFindings(run({ 'AGENTS.md': body })).find((f) => f.id === 'long-file'), undefined);
});

test('findings are ordered errors first, then by tokens', () => {
  const body = Array.from({ length: 230 }, (_, i) => `- rule number ${i} about something specific`).join('\n');
  const f = collectFindings(run({ 'CLAUDE.md': `${body}\n\n@docs/gone.md\n\n${P}\n\n${P}`, 'AGENTS.md': P }));
  assert.deepEqual(f.map((x) => x.level), ['error', 'warn', 'warn', 'info']);
  assert.ok(f[1].tokens >= f[2].tokens);
  assert.equal(f[3].id, 'unread-file');
});

test('codex limit and shadowed files', () => {
  const big = `${'Follow the convention described here carefully. '.repeat(800)}\n`;
  const f = collectFindings(run({ 'AGENTS.md': big, 'AGENTS.override.md': big }));
  assert.ok(f.some((x) => x.id === 'codex-limit' && x.level === 'error'));
  assert.ok(f.some((x) => x.id === 'shadowed-file' && x.path === 'AGENTS.md' && x.tokens > 1000));
});

test('heaviest sections rank always-loaded content and skip the rest', () => {
  const r = run({
    'CLAUDE.md': `# Small\n\n${P}\n\n# Big\n\n${`${P}\n\n`.repeat(6)}`,
    'api/CLAUDE.md': `# On demand\n\n${`${P}\n\n`.repeat(30)}`,
  });
  const s = heaviestSections(r);
  assert.equal(s[0].title, 'Big');
  assert.equal(s[0].path, 'CLAUDE.md');
  assert.ok(!s.some((x) => x.title === 'On demand'));
  assert.equal(heaviestSections(r, { top: 1 }).length, 1);
});

// ---- settings --------------------------------------------------------------

test('settings: a number is a budget for every agent, an object is per agent', () => {
  assert.deepEqual(validate({ budget: 4000 }).config.budget, { '*': 4000 });
  assert.deepEqual(validate({ budget: { 'claude-code': 3000, '*': 5000 } }).config.budget, { 'claude-code': 3000, '*': 5000 });
});

test('settings: bad fields warn and fall back, unknown keys warn', () => {
  const { config, warnings } = validate({ budget: 'lots', maxIncrease: -1, agents: 'codex', ignore: [1], tokenScale: 99, nope: 1, custom: { codex: { always: [] }, 'Bad Id': {}, ok: { always: ['X.md'] } } });
  assert.deepEqual(config, { custom: { ok: { label: 'ok', always: ['X.md'], onDemand: [] } } });
  assert.equal(warnings.length, 8);
});

test('settings: invalid JSON is an error, a missing file is fine', () => {
  assert.throws(() => loadConfig(memoryFS({ '.baseload.json': '{ budget: 1 }' })), ConfigError);
  assert.throws(() => loadConfig(memoryFS({ '.baseload.json': '[1]' })), ConfigError);
  assert.deepEqual(loadConfig(memoryFS({})), { config: {}, warnings: [], found: false });
  assert.equal(loadConfig(memoryFS({ '.baseload.json': '{"budget": 3000}' })).config.budget['*'], 3000);
});

// ---- budgets and diffs -----------------------------------------------------

test('budgets compare always-loaded tokens per agent', () => {
  const r = run({ 'CLAUDE.md': `${P}\n`.repeat(20), 'AGENTS.md': P });
  const claude = r.agents.find((a) => a.id === 'claude-code').always;
  const b = evaluateBudget(r, { budget: { 'claude-code': claude - 10, '*': 100000 } });
  assert.equal(b.ok, false);
  assert.equal(b.rows.find((x) => x.id === 'claude-code').over, 10);
  assert.equal(b.rows.find((x) => x.id === 'codex').over, 0);
  assert.equal(evaluateBudget(r, {}).any, false);
  assert.equal(evaluateBudget(r, { budget: { '*': claude } }).ok, true);
});

test('suggested budgets leave ten percent of room and round up to 100', () => {
  const r = run({ 'CLAUDE.md': `${P}\n`.repeat(60) });
  const now = r.agents[0].always;
  const s = suggestBudget(r)['claude-code'];
  assert.equal(s % 100, 0);
  assert.ok(s >= now * 1.1 && s < now * 1.1 + 100);
  assert.equal(suggestBudget(run({ 'CLAUDE.md': 'tiny' }))['claude-code'], 500);
});

test('diff: added, removed, changed and moved files', () => {
  const base = run({ 'CLAUDE.md': P, '.claude/rules/a.md': P, '.claude/rules/gone.md': P, 'AGENTS.md': P }, { agents: ['claude-code'] });
  const head = run(
    { 'CLAUDE.md': `${P}\n\n${P} And more.`, '.claude/rules/a.md': `---\npaths: "src/**"\n---\n${P}`, '.claude/rules/new.md': P, 'AGENTS.md': P },
    { agents: ['claude-code'] },
  );
  const d = diffScans(base, head).agents[0];
  const status = Object.fromEntries(d.changes.map((c) => [c.path, c.status]));
  assert.deepEqual(status, { 'CLAUDE.md': 'changed', '.claude/rules/a.md': 'moved on demand', '.claude/rules/gone.md': 'removed', '.claude/rules/new.md': 'added' });
  assert.equal(d.delta, d.after - d.before);
  assert.equal(d.changes.reduce((s, c) => s + c.delta, 0), d.delta);
});

test('diff: agents that appear or disappear, and the increase gate', () => {
  const base = run({ 'CLAUDE.md': P });
  const head = run({ 'CLAUDE.md': P, 'AGENTS.md': `${P}\n`.repeat(30) });
  const d = diffScans(base, head);
  const codex = d.agents.find((a) => a.id === 'codex');
  assert.equal(codex.before, 0);
  assert.ok(codex.delta > 400);
  assert.equal(d.agents.find((a) => a.id === 'claude-code').delta, 0);
  assert.deepEqual(increaseViolations(d, 300).map((v) => v.id), ['codex']);
  assert.deepEqual(increaseViolations(d, 100000), []);
  assert.deepEqual(increaseViolations(d, null), []);
  const back = diffScans(head, base).agents.find((a) => a.id === 'codex');
  assert.equal(back.after, 0);
  assert.equal(back.delta, -codex.delta);
});
