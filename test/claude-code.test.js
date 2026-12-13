import assert from 'node:assert/strict';
import { test } from 'node:test';
import { memoryFS } from '../src/fs.js';
import { scan } from '../src/scan.js';
import { entry } from './helpers.js';

const claude = (files, opts = {}) => scan({ fs: memoryFS(files, opts.links), from: opts.from || '', agents: ['claude-code'] }).agents[0];
const P = 'Some project instructions that are long enough to count as real content.';

test('CLAUDE.md, .claude/CLAUDE.md and CLAUDE.local.md all load at launch', () => {
  const a = claude({ 'CLAUDE.md': P, '.claude/CLAUDE.md': P, 'CLAUDE.local.md': P });
  for (const p of ['CLAUDE.md', '.claude/CLAUDE.md', 'CLAUDE.local.md']) assert.equal(entry(a, p).load, 'always', p);
  assert.equal(a.files, 3);
  assert.equal(a.always, a.entries.reduce((s, e) => s + e.tokens, 0));
});

test('files above the start directory load at launch, files below load on demand', () => {
  const files = { 'CLAUDE.md': P, 'packages/CLAUDE.md': P, 'packages/api/CLAUDE.md': P, 'packages/api/src/CLAUDE.md': P, 'packages/web/CLAUDE.md': P };
  const a = claude(files, { from: 'packages/api' });
  assert.equal(entry(a, 'CLAUDE.md').load, 'always');
  assert.match(entry(a, 'CLAUDE.md').reason, /above the start directory/);
  assert.equal(entry(a, 'packages/CLAUDE.md').load, 'always');
  assert.equal(entry(a, 'packages/api/CLAUDE.md').load, 'always');
  assert.equal(entry(a, 'packages/api/src/CLAUDE.md').load, 'on-demand');
  // A sibling package is outside the start directory: never loaded from here.
  assert.equal(entry(a, 'packages/web/CLAUDE.md'), undefined);

  const root = claude(files);
  assert.equal(entry(root, 'packages/web/CLAUDE.md').load, 'on-demand');
  assert.equal(entry(root, 'packages/api/CLAUDE.md').load, 'on-demand');
});

test('imports are expanded, relative to the importing file', () => {
  const a = claude({ 'CLAUDE.md': 'Read @docs/a.md first.', 'docs/a.md': `${P}\n@b.md`, 'docs/b.md': P });
  assert.equal(entry(a, 'docs/a.md').via, 'CLAUDE.md');
  assert.equal(entry(a, 'docs/b.md').via, 'docs/a.md');
  assert.equal(entry(a, 'docs/b.md').load, 'always');
  assert.equal(a.notes.length, 0);
});

test('imports stop after four hops', () => {
  const files = { 'CLAUDE.md': '@h1.md' };
  for (let i = 1; i <= 5; i++) files[`h${i}.md`] = `${P}\n@h${i + 1}.md`;
  files['h6.md'] = P;
  const a = claude(files);
  assert.ok(entry(a, 'h4.md'));
  assert.equal(entry(a, 'h5.md'), undefined);
  const note = a.notes.find((n) => n.type === 'import-depth');
  assert.equal(note.target, 'h5.md');
  assert.equal(note.path, 'h4.md');
});

test('import cycles and repeated imports count each file once', () => {
  const a = claude({ 'CLAUDE.md': '@a.md\n@a.md\n@b.md', 'a.md': `${P}\n@b.md`, 'b.md': `${P}\n@a.md\n@CLAUDE.md` });
  assert.equal(a.entries.filter((e) => e.path === 'a.md').length, 1);
  assert.equal(a.entries.filter((e) => e.path === 'b.md').length, 1);
  assert.equal(a.entries.filter((e) => e.path === 'CLAUDE.md').length, 1);
});

test('imports in code spans and fences are ignored', () => {
  const a = claude({ 'CLAUDE.md': 'Use `@a.md` literally.\n```\n@a.md\n```\n', 'a.md': P });
  assert.equal(entry(a, 'a.md'), undefined);
});

test('a missing import is reported only when it looks like a file', () => {
  const a = claude({ 'CLAUDE.md': 'See @docs/gone.md. Ping @maria, install @acme/ui, mail a@b.co. Read @./nope too.' });
  assert.deepEqual(
    a.notes.filter((n) => n.type === 'broken-import').map((n) => n.raw),
    ['docs/gone.md.', './nope'],
  );
});

test('trailing punctuation does not break an import', () => {
  const a = claude({ 'CLAUDE.md': 'Start with @docs/a.md.', 'docs/a.md': P });
  assert.ok(entry(a, 'docs/a.md'));
  assert.equal(a.notes.length, 0);
});

test('imports that leave the project are noted, not counted', () => {
  const a = claude({ 'CLAUDE.md': '@~/.claude/me.md\n@../shared/rules.md\n@/etc/rules.md' });
  assert.equal(a.notes.filter((n) => n.type === 'external-import').length, 3);
  assert.equal(a.entries.length, 1);
});

test('non-markdown imports are counted whole and not scanned for more imports', () => {
  const a = claude({ 'CLAUDE.md': '@package.json', 'package.json': '{"name":"@scope/x","scripts":{"t":"node @x.md"}}', 'x.md': P });
  assert.ok(entry(a, 'package.json'));
  assert.equal(entry(a, 'x.md'), undefined);
});

test('block HTML comments cost nothing', () => {
  const plain = claude({ 'CLAUDE.md': `${P}\n` });
  const commented = claude({ 'CLAUDE.md': `${P}\n<!-- ${'maintainer note '.repeat(50)} -->\n` });
  assert.equal(commented.always, plain.always);
});

test('AGENTS.md is read only when no CLAUDE.md exists here or above', () => {
  const only = claude({ 'AGENTS.md': P, '.claude/AGENTS.md': P });
  assert.equal(entry(only, 'AGENTS.md').load, 'always');
  assert.equal(entry(only, '.claude/AGENTS.md').load, 'always');

  const both = claude({ 'AGENTS.md': P, 'CLAUDE.md': P });
  assert.equal(entry(both, 'AGENTS.md'), undefined);
  assert.equal(both.notes.find((n) => n.type === 'agents-md-unread').path, 'AGENTS.md');

  const local = claude({ 'AGENTS.md': P, 'CLAUDE.local.md': P });
  assert.equal(entry(local, 'AGENTS.md'), undefined);
});

test('an imported AGENTS.md is counted once and not reported as unread', () => {
  const a = claude({ 'AGENTS.md': P, 'CLAUDE.md': '@AGENTS.md\n\nClaude only: use plan mode.' });
  assert.equal(entry(a, 'AGENTS.md').via, 'CLAUDE.md');
  assert.equal(a.notes.length, 0);
});

test('a CLAUDE.md symlinked to AGENTS.md is counted once', () => {
  const a = claude({ 'AGENTS.md': P }, { links: { 'CLAUDE.md': 'AGENTS.md' } });
  assert.equal(a.entries.filter((e) => e.load === 'always').length, 1);
  assert.equal(a.notes.length, 0);
});

test('nested AGENTS.md loads on demand unless the directory has its own CLAUDE.md', () => {
  const a = claude({ 'AGENTS.md': P, 'api/AGENTS.md': P, 'web/AGENTS.md': P, 'web/CLAUDE.md': P });
  assert.equal(entry(a, 'api/AGENTS.md').load, 'on-demand');
  assert.equal(entry(a, 'web/AGENTS.md'), undefined);
  assert.equal(entry(a, 'web/CLAUDE.md').load, 'on-demand');
});

test('rules without paths load at launch, rules with paths load on demand', () => {
  const a = claude({
    'CLAUDE.md': P,
    '.claude/rules/style.md': P,
    '.claude/rules/deep/api.md': `---\npaths:\n  - "src/api/**"\n---\n${P}`,
    '.claude/rules/inline.md': `---\npaths: ["a/**", "b/**"]\n---\n${P}`,
    '.claude/rules/notes.txt': P,
    'pkg/.claude/rules/db.md': P,
  });
  assert.equal(entry(a, '.claude/rules/style.md').load, 'always');
  assert.equal(entry(a, '.claude/rules/deep/api.md').load, 'on-demand');
  assert.deepEqual(entry(a, '.claude/rules/deep/api.md').scope, ['src/api/**']);
  assert.deepEqual(entry(a, '.claude/rules/inline.md').scope, ['a/**', 'b/**']);
  assert.equal(entry(a, '.claude/rules/notes.txt'), undefined);
  assert.equal(entry(a, 'pkg/.claude/rules/db.md').load, 'on-demand');
});

test('rule frontmatter is not counted as content', () => {
  const bare = claude({ '.claude/rules/a.md': P });
  const fm = claude({ '.claude/rules/a.md': `---\ndescription: ${'x '.repeat(200)}\n---\n${P}` });
  assert.equal(fm.always, bare.always);
});

test('skills list a description at launch and keep the body on demand', () => {
  const a = claude({ '.claude/skills/deploy/SKILL.md': `---\nname: deploy\ndescription: Ship the app.\nwhen_to_use: When asked to release.\n---\n${P.repeat(20)}` });
  const listing = entry(a, '.claude/skills/deploy/SKILL.md', 'listing');
  const body = entry(a, '.claude/skills/deploy/SKILL.md');
  assert.equal(listing.load, 'always');
  assert.equal(body.load, 'on-demand');
  assert.ok(listing.tokens < 20);
  assert.ok(body.tokens > 200);
  assert.equal(a.always, listing.tokens);
});

test('disable-model-invocation keeps a skill out of the listing', () => {
  const a = claude({ '.claude/skills/rotate/SKILL.md': `---\ndescription: Rotate secrets.\ndisable-model-invocation: true\n---\n${P}` });
  assert.equal(entry(a, '.claude/skills/rotate/SKILL.md', 'listing'), undefined);
  assert.equal(a.always, 0);
  assert.equal(entry(a, '.claude/skills/rotate/SKILL.md').load, 'on-demand');
});

test('a description past 1,536 characters is cut and reported', () => {
  const a = claude({ '.claude/skills/long/SKILL.md': `---\ndescription: ${'refund policy words '.repeat(120)}\n---\nBody` });
  const note = a.notes.find((n) => n.type === 'listing-truncated');
  assert.equal(note.limit, 1536);
  assert.ok(note.chars > 1536);
  const short = claude({ '.claude/skills/long/SKILL.md': `---\ndescription: ${'refund policy words '.repeat(76)}\n---\nBody` });
  assert.ok(Math.abs(entry(a, '.claude/skills/long/SKILL.md', 'listing').tokens - entry(short, '.claude/skills/long/SKILL.md', 'listing').tokens) < 12);
});

test('commands fall back to their first line, subagents need frontmatter', () => {
  const a = claude({
    '.claude/commands/git/changelog.md': 'Write the changelog entry.\n\nGroup by type.',
    '.claude/agents/reviewer.md': `---\nname: reviewer\ndescription: Reviews diffs.\n---\n${P}`,
    '.claude/agents/README.md': 'Notes for humans.',
  });
  assert.equal(entry(a, '.claude/commands/git/changelog.md', 'listing').load, 'always');
  assert.equal(entry(a, '.claude/agents/reviewer.md', 'listing').load, 'always');
  assert.match(entry(a, '.claude/agents/reviewer.md').reason, /only inside the subagent/);
  assert.equal(entry(a, '.claude/agents/README.md', 'listing'), undefined);
  assert.equal(entry(a, '.claude/agents/README.md'), undefined);
});

test('MCP servers are named as not measured', () => {
  const a = claude({ 'CLAUDE.md': P, '.mcp.json': '{"mcpServers":{"a":{},"b":{},"c":{}}}' });
  assert.ok(a.unmeasured.some((u) => u.includes('3 MCP servers')));
  const broken = claude({ 'CLAUDE.md': P, '.mcp.json': '{not json' });
  assert.ok(!broken.unmeasured.some((u) => u.includes('MCP')));
});

test('user-level files are included only when asked for', () => {
  const project = memoryFS({ 'CLAUDE.md': '@~/.claude/shared.md\n' + P });
  const home = memoryFS({ 'CLAUDE.md': P, 'rules/me.md': P, 'rules/scoped.md': `---\npaths: "x/**"\n---\n${P}`, 'skills/mine/SKILL.md': '---\ndescription: Mine.\n---\nBody', 'shared.md': P });
  const without = scan({ fs: project, agents: ['claude-code'] }).agents[0];
  assert.equal(entry(without, '~/.claude/CLAUDE.md'), undefined);
  assert.equal(without.notes.filter((n) => n.type === 'external-import').length, 1);

  const withUser = scan({ fs: project, agents: ['claude-code'], userMounts: [{ prefix: '~/.claude/', fs: home }] }).agents[0];
  assert.equal(entry(withUser, '~/.claude/CLAUDE.md').load, 'always');
  assert.equal(entry(withUser, '~/.claude/rules/me.md').load, 'always');
  assert.equal(entry(withUser, '~/.claude/rules/scoped.md').load, 'on-demand');
  assert.equal(entry(withUser, '~/.claude/skills/mine/SKILL.md', 'listing').load, 'always');
  assert.equal(entry(withUser, '~/.claude/shared.md').via, 'CLAUDE.md');
  assert.equal(withUser.notes.length, 0);
});
