import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { hookMessage } from '../src/hook.js';
import { ROOT, node, repo, tmpDir, write } from './helpers.js';

const P = 'Always use TypeScript strict mode and never use default exports, because named exports keep refactors safe across the monorepo.';
const HOOK = path.join(ROOT, 'hooks', 'post-edit.mjs');
const edit = (cwd, file) => ({ hook_event_name: 'PostToolUse', tool_name: 'Edit', cwd, tool_input: { file_path: file } });

test('silent when the edit is not an instruction file', () => {
  const dir = repo({ 'CLAUDE.md': P, 'src/app.ts': 'export const a = 1;' });
  assert.equal(hookMessage(edit(dir, path.join(dir, 'src/app.ts')), {}), null);
  assert.equal(hookMessage(edit(dir, 'README.md'), {}), null);
  assert.equal(hookMessage({ cwd: dir }, {}), null);
  assert.equal(hookMessage(edit(dir, '/etc/hosts'), {}), null);
});

test('silent when an instruction file changes but nothing is wrong', () => {
  const dir = repo({ 'CLAUDE.md': P });
  write(dir, { 'CLAUDE.md': `${P}\n\nOne more short line.` });
  assert.equal(hookMessage(edit(dir, path.join(dir, 'CLAUDE.md')), {}), null);
});

test('speaks when a budget is broken', () => {
  const dir = repo({ 'CLAUDE.md': P, '.baseload.json': JSON.stringify({ budget: 60 }) });
  write(dir, { 'CLAUDE.md': `${P}\n`.repeat(10) });
  const m = hookMessage(edit(dir, path.join(dir, 'CLAUDE.md')), {});
  assert.match(m, /^baseload: Claude Code now loads [\d,]+ tokens before the first prompt, [\d,]+ over the 60 budget in \.baseload\.json\./);
  assert.ok(m.includes('path-scoped rule'));
});

test('speaks when the session adds a lot, even with no budget', () => {
  const dir = repo({ 'CLAUDE.md': P });
  write(dir, { 'CLAUDE.md': `${P}\n`.repeat(40) });
  const m = hookMessage(edit(dir, 'CLAUDE.md'), {});
  assert.match(m, /Edits since the last commit add [\d,]+ tokens to what Claude Code loads at the start of every session/);
});

test('speaks about problems in the edited file only', () => {
  const dir = repo({ 'CLAUDE.md': P, '.claude/rules/a.md': P });
  write(dir, { 'CLAUDE.md': `${P}\n@docs/gone.md` });
  assert.match(hookMessage(edit(dir, 'CLAUDE.md'), {}), /@docs\/gone\.md does not point to a file/);
  assert.equal(hookMessage(edit(dir, '.claude/rules/a.md'), {}), null);
});

test('an imported doc counts as an instruction file', () => {
  const dir = repo({ 'CLAUDE.md': '@docs/style.md', 'docs/style.md': P, 'docs/other.md': P, '.baseload.json': JSON.stringify({ budget: 50 }) });
  write(dir, { 'docs/style.md': `${P}\n`.repeat(10), 'docs/other.md': `${P}\n`.repeat(10) });
  assert.match(hookMessage(edit(dir, 'docs/style.md'), {}), /over the 50 budget/);
  assert.equal(hookMessage(edit(dir, 'docs/other.md'), {}), null);
});

test('works outside git and can be switched off', () => {
  const dir = tmpDir();
  write(dir, { 'CLAUDE.md': `${P}\n`.repeat(10), '.baseload.json': JSON.stringify({ budget: 60 }) });
  assert.match(hookMessage(edit(dir, 'CLAUDE.md'), {}), /over the 60 budget/);
  assert.equal(hookMessage(edit(dir, 'CLAUDE.md'), { BASELOAD_HOOK: 'off' }), null);
});

test('the hook script prints additionalContext JSON and always exits 0', () => {
  const dir = repo({ 'CLAUDE.md': P, '.baseload.json': JSON.stringify({ budget: 60 }) });
  write(dir, { 'CLAUDE.md': `${P}\n`.repeat(10) });
  const r = node(HOOK, { input: JSON.stringify(edit(dir, path.join(dir, 'CLAUDE.md'))) });
  assert.equal(r.code, 0);
  const j = JSON.parse(r.out);
  assert.equal(j.hookSpecificOutput.hookEventName, 'PostToolUse');
  assert.match(j.hookSpecificOutput.additionalContext, /^baseload: /);

  for (const input of ['', 'not json', '{}', JSON.stringify(edit('/no/such/dir', 'CLAUDE.md'))]) {
    const quiet = node(HOOK, { input });
    assert.equal(quiet.code, 0, input);
    assert.equal(quiet.out, '', input);
  }
});

test('a broken settings file never breaks the session', () => {
  const dir = repo({ 'CLAUDE.md': P, '.baseload.json': '{ nope' });
  const r = node(HOOK, { input: JSON.stringify(edit(dir, 'CLAUDE.md')) });
  assert.equal(r.code, 0);
  assert.equal(r.out, '');
});

test('hooks.json points at the script that exists', () => {
  const cfg = JSON.parse(fs.readFileSync(path.join(ROOT, 'hooks', 'hooks.json'), 'utf8'));
  const h = cfg.hooks.PostToolUse[0];
  assert.equal(h.matcher, 'Edit|Write|MultiEdit');
  assert.equal(h.hooks[0].command, 'node');
  const script = h.hooks[0].args[0].replace('${CLAUDE_PLUGIN_ROOT}', ROOT);
  assert.ok(fs.existsSync(script));
});
