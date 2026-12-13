import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findImports, looksLikeFileImport, splitBlocks, splitSections, stripBlockComments } from '../src/markdown.js';

test('block comments are removed, comments in fences are kept', () => {
  const t = 'A\n<!-- note -->\nB\n<!--\nmulti\nline\n-->\nC\n```html\n<!-- kept -->\n```\n';
  const out = stripBlockComments(t);
  assert.ok(!out.includes('note'));
  assert.ok(!out.includes('multi'));
  assert.ok(out.includes('<!-- kept -->'));
  assert.deepEqual(out.split('\n').filter(Boolean), ['A', 'B', 'C', '```html', '<!-- kept -->', '```']);
});

test('inline comments in the middle of a line are left alone', () => {
  assert.equal(stripBlockComments('keep <!-- this --> here'), 'keep <!-- this --> here');
});

test('imports are found outside code, not inside it', () => {
  const t = ['See @docs/a.md and @./b.md for details.', '`@docs/span.md` stays literal', '```', '@docs/fenced.md', '```', '~~~', '@docs/tilde.md', '~~~', '@README.md'].join('\n');
  assert.deepEqual(
    findImports(t).map((i) => i.raw),
    ['docs/a.md', './b.md', 'README.md'],
  );
  assert.equal(findImports(t)[2].line, 9);
});

test('emails and mid-word @ are not imports, escaped spaces are kept', () => {
  assert.deepEqual(findImports('mail ops@acme.test now').length, 0);
  assert.deepEqual(findImports('@Design\\ Docs/api.md')[0].raw, 'Design Docs/api.md');
});

test('a longer closing fence closes, a shorter one does not', () => {
  const t = '````\n```\n@inside.md\n````\n@outside.md';
  assert.deepEqual(
    findImports(t).map((i) => i.raw),
    ['outside.md'],
  );
});

test('which unresolved @ tokens look like files', () => {
  for (const yes of ['README.md', './docs/setup', '../shared/rules.md', '~/notes.md', 'docs/api.md.', 'config/app.yaml']) assert.equal(looksLikeFileImport(yes), true, yes);
  for (const no of ['maria', 'acme/ui', 'types/node', 'latest', '<DIR>/identity.md', '{name}.md', 'docs/*.md', '$HOME/x.md']) assert.equal(looksLikeFileImport(no), false, no);
});

test('sections split at headings, never inside fences', () => {
  const t = 'intro\n\n# One\na\n```\n# not a heading\n```\n## Two ##\nb\n';
  const s = splitSections(t);
  assert.deepEqual(
    s.map((x) => [x.title, x.level, x.line]),
    [
      ['(top of file)', 0, 1],
      ['One', 1, 3],
      ['Two', 2, 8],
    ],
  );
  assert.ok(s[1].text.includes('# not a heading'));
});

test('blocks split on blank lines and keep fenced code whole', () => {
  const t = 'para one\nstill one\n\n- a\n- b\n\n```js\nconst x = 1;\n\nconst y = 2;\n```\n\nlast';
  const b = splitBlocks(t);
  assert.equal(b.length, 4);
  assert.ok(b[2].text.startsWith('```js') && b[2].text.endsWith('```'));
  assert.equal(b[2].line, 7);
});

test('block keys ignore case, list markers and emphasis', () => {
  const [a] = splitBlocks('- **Never** use default exports.');
  const [b] = splitBlocks('* never use `default` exports.');
  assert.equal(a.key, b.key);
});
