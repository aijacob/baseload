import assert from 'node:assert/strict';
import { test } from 'node:test';
import { memoryFS } from '../src/fs.js';
import { scan, UsageError } from '../src/scan.js';
import { entry } from './helpers.js';

const P = 'Some project instructions that are long enough to count as real content.';
const one = (id, files, opts = {}) => scan({ fs: memoryFS(files), from: opts.from || '', agents: [id], config: opts.config || {}, userMounts: opts.userMounts || null }).agents[0];
const detected = (files, config = {}) => scan({ fs: memoryFS(files), config }).agents.map((a) => a.id);

// ---- Codex -----------------------------------------------------------------

test('codex: one file per directory from the root to the start directory', () => {
  const files = { 'AGENTS.md': P, 'services/AGENTS.md': P, 'services/pay/AGENTS.md': P, 'services/pay/src/AGENTS.md': P, 'web/AGENTS.md': P };
  const a = one('codex', files, { from: 'services/pay' });
  assert.deepEqual(
    a.entries.filter((e) => e.load === 'always').map((e) => e.path),
    ['AGENTS.md', 'services/AGENTS.md', 'services/pay/AGENTS.md'],
  );
  assert.equal(entry(a, 'services/pay/src/AGENTS.md').load, 'on-demand');
  assert.equal(entry(a, 'web/AGENTS.md'), undefined);
});

test('codex: AGENTS.override.md replaces AGENTS.md in its directory', () => {
  const a = one('codex', { 'AGENTS.md': P, 'AGENTS.override.md': `${P} Override.` });
  assert.equal(entry(a, 'AGENTS.override.md').load, 'always');
  assert.equal(entry(a, 'AGENTS.md'), undefined);
  assert.equal(a.notes.find((n) => n.type === 'codex-shadowed').path, 'AGENTS.md');
});

test('codex: empty files are skipped, so an empty override does not shadow', () => {
  const a = one('codex', { 'AGENTS.md': P, 'AGENTS.override.md': '  \n' });
  assert.equal(entry(a, 'AGENTS.md').load, 'always');
  assert.equal(a.notes.length, 0);
});

test('codex: reports when the chain passes 32 KiB', () => {
  const big = `${'Follow the convention described here carefully. '.repeat(400)}\n`;
  const under = one('codex', { 'AGENTS.md': big });
  assert.equal(under.notes.length, 0);
  const over = one('codex', { 'AGENTS.md': big, 'app/AGENTS.md': big }, { from: 'app' });
  const note = over.notes.find((n) => n.type === 'codex-limit');
  assert.equal(note.path, 'app/AGENTS.md');
  assert.ok(note.bytes > 32768);
});

test('codex: global file only with user mounts', () => {
  const home = memoryFS({ 'AGENTS.md': P });
  const a = one('codex', { 'AGENTS.md': P }, { userMounts: [{ prefix: '~/.codex/', fs: home }] });
  assert.equal(entry(a, '~/.codex/AGENTS.md').load, 'always');
  assert.equal(entry(one('codex', { 'AGENTS.md': P }), '~/.codex/AGENTS.md'), undefined);
});

// ---- Cursor ----------------------------------------------------------------

test('cursor: the four rule types', () => {
  const a = one('cursor', {
    '.cursor/rules/always.mdc': `---\ndescription: Core\nglobs: src/**\nalwaysApply: true\n---\n${P}`,
    '.cursor/rules/auto.mdc': `---\ndescription: React\nglobs: src/**/*.{ts,tsx}, ui/**\nalwaysApply: false\n---\n${P}`,
    '.cursor/rules/smart.mdc': `---\ndescription: How to write migrations\nalwaysApply: false\n---\n${P}`,
    '.cursor/rules/manual.mdc': `---\nalwaysApply: false\n---\n${P}`,
    '.cursor/rules/bare.md': P,
  });
  assert.equal(entry(a, '.cursor/rules/always.mdc').load, 'always');
  assert.equal(entry(a, '.cursor/rules/auto.mdc').load, 'on-demand');
  assert.deepEqual(entry(a, '.cursor/rules/auto.mdc').scope, ['src/**/*.{ts,tsx}', 'ui/**']);
  assert.equal(entry(a, '.cursor/rules/smart.mdc', 'listing').load, 'always');
  assert.equal(entry(a, '.cursor/rules/smart.mdc').load, 'on-demand');
  assert.equal(entry(a, '.cursor/rules/manual.mdc').load, 'on-demand');
  assert.equal(entry(a, '.cursor/rules/bare.md').load, 'on-demand');
  // Always loaded: one whole rule plus one description line.
  assert.equal(a.always, entry(a, '.cursor/rules/always.mdc').tokens + entry(a, '.cursor/rules/smart.mdc', 'listing').tokens);
});

test('cursor: frontmatter is not counted, root AGENTS.md and .cursorrules are', () => {
  const a = one('cursor', { '.cursorrules': P, 'AGENTS.md': P, 'pkg/AGENTS.md': P, 'pkg/.cursor/rules/x.mdc': `---\nalwaysApply: true\n---\n${P}` });
  assert.equal(entry(a, '.cursorrules').load, 'always');
  assert.equal(entry(a, 'AGENTS.md').load, 'always');
  assert.equal(entry(a, 'pkg/AGENTS.md').load, 'on-demand');
  assert.equal(entry(a, 'pkg/.cursor/rules/x.mdc').load, 'on-demand');
  assert.equal(entry(a, '.cursorrules').tokens, entry(a, 'pkg/.cursor/rules/x.mdc').tokens);
});

// ---- Copilot ---------------------------------------------------------------

test('copilot: repository file always, path-specific files by applyTo', () => {
  const a = one('copilot', {
    '.github/copilot-instructions.md': P,
    '.github/instructions/all.instructions.md': `---\napplyTo: "**"\n---\n${P}`,
    '.github/instructions/deep/web.instructions.md': `---\napplyTo: "web/**/*.ts,web/**/*.tsx"\n---\n${P}`,
    '.github/instructions/none.instructions.md': P,
    '.github/instructions/readme.md': P,
  });
  assert.equal(entry(a, '.github/copilot-instructions.md').load, 'always');
  assert.equal(entry(a, '.github/instructions/all.instructions.md').load, 'always');
  assert.equal(entry(a, '.github/instructions/deep/web.instructions.md').load, 'on-demand');
  assert.deepEqual(entry(a, '.github/instructions/deep/web.instructions.md').scope, ['web/**/*.ts', 'web/**/*.tsx']);
  assert.equal(entry(a, '.github/instructions/none.instructions.md').load, 'on-demand');
  assert.equal(entry(a, '.github/instructions/readme.md'), undefined);
});

test('copilot: AGENTS.md first, then a root CLAUDE.md or GEMINI.md', () => {
  const withAgents = one('copilot', { 'AGENTS.md': P, 'CLAUDE.md': P, 'api/AGENTS.md': P });
  assert.equal(entry(withAgents, 'AGENTS.md').load, 'always');
  assert.equal(entry(withAgents, 'api/AGENTS.md').load, 'on-demand');
  assert.equal(entry(withAgents, 'CLAUDE.md'), undefined);
  const claudeOnly = one('copilot', { 'CLAUDE.md': P, 'GEMINI.md': P });
  assert.equal(entry(claudeOnly, 'CLAUDE.md').load, 'always');
  assert.equal(entry(claudeOnly, 'GEMINI.md'), undefined);
  assert.equal(entry(one('copilot', { 'GEMINI.md': P }), 'GEMINI.md').load, 'always');
});

// ---- detection, selection, settings ----------------------------------------

test('agents are reported only when their own files exist', () => {
  assert.deepEqual(detected({ 'README.md': P }), []);
  assert.deepEqual(detected({ 'CLAUDE.md': P }), ['claude-code']);
  assert.deepEqual(detected({ 'AGENTS.md': P }), ['codex']);
  assert.deepEqual(detected({ 'sub/AGENTS.md': P }), ['codex']);
  assert.deepEqual(detected({ '.cursorrules': P }), ['cursor']);
  assert.deepEqual(detected({ '.cursor/rules/a.mdc': P }), ['cursor']);
  assert.deepEqual(detected({ '.github/copilot-instructions.md': P }), ['copilot']);
  assert.deepEqual(detected({ '.claude/skills/x/SKILL.md': P, 'AGENTS.md': P, '.cursor/rules/a.mdc': P, '.github/instructions/a.instructions.md': P }), ['claude-code', 'codex', 'cursor', 'copilot']);
});

test('asking for an agent reports it even with nothing to load', () => {
  const r = scan({ fs: memoryFS({ 'README.md': P }), agents: ['cursor'] });
  assert.equal(r.agents.length, 1);
  assert.equal(r.agents[0].always, 0);
  assert.throws(() => scan({ fs: memoryFS({}), agents: ['gemini'] }), UsageError);
});

test('settings: agents list, ignore globs and tokenScale', () => {
  const files = { 'CLAUDE.md': P, 'AGENTS.md': P, 'examples/demo/CLAUDE.md': P, 'CLAUDE.local.md': P };
  assert.deepEqual(detected(files, { agents: ['codex'] }), ['codex']);
  const ignored = scan({ fs: memoryFS(files), config: { ignore: ['examples/', 'CLAUDE.local.md'] }, agents: ['claude-code'] }).agents[0];
  assert.equal(entry(ignored, 'examples/demo/CLAUDE.md'), undefined);
  assert.equal(entry(ignored, 'CLAUDE.local.md'), undefined);
  const base = one('codex', files);
  const doubled = one('codex', files, { config: { tokenScale: 2 } });
  assert.equal(doubled.always, base.always * 2);
});

test('custom agents load the files their globs name', () => {
  const config = { custom: { gemini: { label: 'Gemini CLI', always: ['GEMINI.md'], onDemand: ['**/GEMINI.md'] } } };
  const r = scan({ fs: memoryFS({ 'GEMINI.md': P, 'api/GEMINI.md': P, 'CLAUDE.md': P }), config });
  const g = r.agents.find((a) => a.id === 'gemini');
  assert.equal(g.label, 'Gemini CLI');
  assert.equal(entry(g, 'GEMINI.md').load, 'always');
  assert.equal(entry(g, 'api/GEMINI.md').load, 'on-demand');
  assert.equal(g.entries.length, 2);
  // Not reported when none of its files exist.
  assert.deepEqual(scan({ fs: memoryFS({ 'CLAUDE.md': P }), config }).agents.map((a) => a.id), ['claude-code']);
});

test('the start directory is normalised', () => {
  const files = { 'AGENTS.md': P, 'a/b/AGENTS.md': P };
  for (const from of ['a/b', './a/b', 'a/b/', 'a\\b']) assert.equal(one('codex', files, { from }).files, 2, from);
});
