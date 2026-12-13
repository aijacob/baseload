import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseFrontmatter, toList } from '../src/frontmatter.js';

test('no frontmatter leaves the text alone', () => {
  const r = parseFrontmatter('# Title\n\nBody\n');
  assert.equal(r.hasFrontmatter, false);
  assert.equal(r.body, '# Title\n\nBody\n');
  assert.deepEqual(r.data, {});
});

test('an unclosed block is not frontmatter', () => {
  const r = parseFrontmatter('---\ndescription: x\n\nBody');
  assert.equal(r.hasFrontmatter, false);
});

test('scalars, booleans and quotes', () => {
  const r = parseFrontmatter('---\nname: deploy\ndescription: "Ship it: now"\nalwaysApply: true\ndisable-model-invocation: false\nempty:\n---\nBody\n');
  assert.equal(r.data.name, 'deploy');
  assert.equal(r.data.description, 'Ship it: now');
  assert.equal(r.data.alwaysApply, true);
  assert.equal(r.data['disable-model-invocation'], false);
  assert.equal(r.data.empty, null);
  assert.equal(r.body, 'Body\n');
});

test('block lists, inline lists and comma strings all become lists', () => {
  const a = parseFrontmatter('---\npaths:\n  - "src/**/*.ts"\n  - lib/**\n---\n').data.paths;
  assert.deepEqual(toList(a), ['src/**/*.ts', 'lib/**']);
  const b = parseFrontmatter('---\nglobs: ["a/**", \'b/*.md\']\n---\n').data.globs;
  assert.deepEqual(toList(b), ['a/**', 'b/*.md']);
  const c = parseFrontmatter('---\napplyTo: "**/*.ts,**/*.tsx"\n---\n').data.applyTo;
  assert.deepEqual(toList(c), ['**/*.ts', '**/*.tsx']);
});

test('commas inside braces do not split a glob', () => {
  const g = parseFrontmatter('---\nglobs: packages/web/**/*.{ts,tsx}, packages/ui/**\n---\n').data.globs;
  assert.deepEqual(toList(g), ['packages/web/**/*.{ts,tsx}', 'packages/ui/**']);
});

test('unquoted globs starting with a star survive', () => {
  assert.deepEqual(toList(parseFrontmatter('---\nglobs: *.ts\n---\n').data.globs), ['*.ts']);
});

test('folded and literal block scalars', () => {
  const r = parseFrontmatter('---\ndescription: >\n  Use this when the user\n  asks for a refund.\nnotes: |\n  line one\n  line two\nname: x\n---\n');
  assert.equal(r.data.description, 'Use this when the user asks for a refund.');
  assert.equal(r.data.notes, 'line one\nline two');
  assert.equal(r.data.name, 'x');
});

test('plain scalars continued on indented lines', () => {
  const r = parseFrontmatter('---\ndescription: Use this when the user\n  asks for a refund.\nname: x\n---\n');
  assert.equal(r.data.description, 'Use this when the user asks for a refund.');
});

test('CRLF files and a leading BOM', () => {
  const r = parseFrontmatter('\uFEFF---\r\nalwaysApply: true\r\nglobs: a/**\r\n---\r\nBody\r\n');
  assert.equal(r.data.alwaysApply, true);
  assert.deepEqual(toList(r.data.globs), ['a/**']);
  assert.equal(r.body, 'Body\r\n');
});

test('comments after values are dropped, hashes inside quotes are kept', () => {
  const r = parseFrontmatter('---\nname: deploy # the main one\ndescription: "issue #12"\n---\n');
  assert.equal(r.data.name, 'deploy');
  assert.equal(r.data.description, 'issue #12');
});

test('toList handles missing and odd values', () => {
  assert.deepEqual(toList(undefined), []);
  assert.deepEqual(toList(null), []);
  assert.deepEqual(toList(''), []);
  assert.deepEqual(toList(true), []);
});
