import assert from 'node:assert/strict';
import { test } from 'node:test';
import { globToRegExp, matcher } from '../src/glob.js';

test('single star stays inside one directory, double star crosses them', () => {
  assert.ok(globToRegExp('src/*.ts').test('src/a.ts'));
  assert.ok(!globToRegExp('src/*.ts').test('src/x/a.ts'));
  assert.ok(globToRegExp('src/**/*.ts').test('src/a.ts'));
  assert.ok(globToRegExp('src/**/*.ts').test('src/x/y/a.ts'));
  assert.ok(globToRegExp('**/GEMINI.md').test('GEMINI.md'));
  assert.ok(globToRegExp('**/GEMINI.md').test('a/b/GEMINI.md'));
  assert.ok(!globToRegExp('**/GEMINI.md').test('a/NOT-GEMINI.md'));
});

test('braces, question marks and classes', () => {
  const re = globToRegExp('docs/*.{md,mdx}');
  assert.ok(re.test('docs/a.md') && re.test('docs/a.mdx') && !re.test('docs/a.txt'));
  assert.ok(globToRegExp('v?.md').test('v1.md'));
  assert.ok(globToRegExp('[ab].md').test('a.md') && !globToRegExp('[!ab].md').test('a.md'));
});

test('dots are literal', () => {
  assert.ok(!globToRegExp('a.md').test('axmd'));
});

test('ignore patterns work like .gitignore for the common cases', () => {
  const m = matcher(['CLAUDE.local.md', 'vendor/', 'examples/**', 'docs']);
  assert.ok(m('CLAUDE.local.md'));
  assert.ok(m('packages/api/CLAUDE.local.md'));
  assert.ok(m('vendor/lib/AGENTS.md'));
  assert.ok(m('examples/a/CLAUDE.md'));
  assert.ok(m('docs/guide.md'));
  assert.ok(!m('CLAUDE.md'));
  assert.ok(!m('src/vendored.md'));
  assert.equal(matcher([])('anything'), false);
});
