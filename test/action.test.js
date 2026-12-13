import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { test } from 'node:test';
import { ROOT, commitAll, git, nodeAsync, repo, tmpDir, write } from './helpers.js';

const P = 'Always use TypeScript strict mode and never use default exports, because named exports keep refactors safe across the monorepo.';
const ACTION = path.join(ROOT, 'action', 'index.js');

/** A stand-in for the GitHub REST API that records what the action sends. */
function fakeGitHub(existing = []) {
  const calls = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (d) => (body += d));
    req.on('end', () => {
      calls.push({ method: req.method, url: req.url, auth: req.headers.authorization, body: body ? JSON.parse(body) : null });
      res.setHeader('content-type', 'application/json');
      if (req.method === 'GET') return res.end(JSON.stringify(existing));
      res.statusCode = req.method === 'POST' ? 201 : 200;
      res.end(JSON.stringify({ id: 99 }));
    });
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ calls, url: `http://127.0.0.1:${server.address().port}`, close: () => server.close() })));
}

/** A repository with a base commit and a "pull request" change on top. */
function pullRequest(baseFiles, headFiles) {
  const dir = repo(baseFiles);
  const baseSha = git(dir, 'rev-parse', 'HEAD').trim();
  write(dir, headFiles);
  commitAll(dir, 'pr');
  const work = tmpDir();
  const event = path.join(work, 'event.json');
  fs.writeFileSync(event, JSON.stringify({ pull_request: { number: 7, base: { sha: baseSha, ref: 'main' } } }));
  return { dir, baseSha, event, summary: path.join(work, 'summary.md'), output: path.join(work, 'output.txt') };
}

function envFor(pr, api, inputs = {}) {
  const env = {
    GITHUB_WORKSPACE: pr.dir,
    GITHUB_EVENT_PATH: pr.event,
    GITHUB_STEP_SUMMARY: pr.summary,
    GITHUB_OUTPUT: pr.output,
    GITHUB_REPOSITORY: 'acme/shop',
    GITHUB_API_URL: api ? api.url : 'http://127.0.0.1:9',
    'INPUT_GITHUB-TOKEN': 'test-token',
    INPUT_COMMENT: 'on-change',
    INPUT_MODE: 'strict',
    'INPUT_WORKING-DIRECTORY': '.',
    INPUT_BUDGET: '',
    'INPUT_MAX-INCREASE': '',
  };
  for (const [k, v] of Object.entries(inputs)) env[`INPUT_${k.toUpperCase()}`] = v;
  return env;
}

test('a pull request that adds context gets a comment, a summary and outputs', async () => {
  const api = await fakeGitHub();
  const pr = pullRequest({ 'CLAUDE.md': P }, { 'CLAUDE.md': `${P}\n`.repeat(20) });
  const r = await nodeAsync(ACTION, { env: envFor(pr, api) });
  api.close();
  assert.equal(r.code, 0, r.out + r.err);

  const post = api.calls.find((c) => c.method === 'POST');
  assert.equal(post.url, '/repos/acme/shop/issues/7/comments');
  assert.equal(post.auth, 'Bearer test-token');
  assert.ok(post.body.body.startsWith('<!-- baseload-report -->'));
  assert.ok(post.body.body.includes('This change adds to what agents load before the first prompt.'));
  assert.ok(post.body.body.includes('Compared with `main ('));

  assert.equal(fs.readFileSync(pr.summary, 'utf8').trim(), post.body.body.trim());
  const out = fs.readFileSync(pr.output, 'utf8');
  assert.match(out, /^ok=true$/m);
  assert.ok(JSON.parse(/^tokens=(.*)$/m.exec(out)[1])['claude-code'] > 400);
});

test('an existing comment is updated instead of adding a second one', async () => {
  const api = await fakeGitHub([{ id: 41, body: 'unrelated' }, { id: 42, body: '<!-- baseload-report -->\nold numbers' }]);
  const pr = pullRequest({ 'CLAUDE.md': P }, { 'CLAUDE.md': `${P}\n`.repeat(20) });
  await nodeAsync(ACTION, { env: envFor(pr, api) });
  api.close();
  assert.deepEqual(api.calls.filter((c) => c.method !== 'GET').map((c) => [c.method, c.url]), [['PATCH', '/repos/acme/shop/issues/comments/42']]);
});

test('no comment when nothing moved, unless asked to always comment', async () => {
  const pr = pullRequest({ 'CLAUDE.md': P }, { 'src/app.ts': 'export const a = 1;' });
  const quiet = await fakeGitHub();
  const r = await nodeAsync(ACTION, { env: envFor(pr, quiet) });
  quiet.close();
  assert.equal(r.code, 0);
  assert.equal(quiet.calls.filter((c) => c.method !== 'GET').length, 0);

  const loud = await fakeGitHub();
  await nodeAsync(ACTION, { env: envFor(pr, loud, { comment: 'always' }) });
  loud.close();
  assert.equal(loud.calls.filter((c) => c.method === 'POST').length, 1);

  const never = await fakeGitHub();
  await nodeAsync(ACTION, { env: envFor(pr, never, { comment: 'never' }) });
  never.close();
  assert.equal(never.calls.length, 0);
});

test('fails over budget, over the increase limit and on errors; warn mode reports only', async () => {
  const pr = pullRequest({ 'CLAUDE.md': P }, { 'CLAUDE.md': `${P}\n`.repeat(20) });
  const run = async (inputs) => {
    const api = await fakeGitHub();
    const r = await nodeAsync(ACTION, { env: envFor(pr, api, inputs) });
    api.close();
    return r;
  };
  const budget = await run({ budget: '100' });
  assert.equal(budget.code, 1);
  assert.match(budget.out, /::error title=baseload::Claude Code loads [\d,]+ tokens before the first prompt, budget 100/);
  assert.match(fs.readFileSync(pr.output, 'utf8'), /ok=false\n[^\n]*\n$/);

  const increase = await run({ 'max-increase': '50' });
  assert.equal(increase.code, 1);
  assert.match(increase.out, /grew by [\d,]+ always-loaded tokens, more than the 50 allowed/);

  assert.equal((await run({ budget: '100', mode: 'warn' })).code, 0);
  assert.equal((await run({ budget: '100000', 'max-increase': '100000' })).code, 0);

  const bad = await run({ mode: 'loud' });
  assert.equal(bad.code, 2);
  assert.match(bad.out, /::error title=baseload::input "mode" must be/);
});

test('error findings are annotated on the right line', async () => {
  const api = await fakeGitHub();
  const pr = pullRequest({ 'CLAUDE.md': P }, { 'CLAUDE.md': `${P}\n\n@docs/gone.md` });
  const r = await nodeAsync(ACTION, { env: envFor(pr, api) });
  api.close();
  assert.equal(r.code, 1);
  assert.match(r.out, /::error file=CLAUDE\.md,line=3,title=baseload::@docs\/gone\.md does not point to a file/);
});

test('a refused comment is a warning, not a failure', async () => {
  const pr = pullRequest({ 'CLAUDE.md': P }, { 'CLAUDE.md': `${P}\n`.repeat(20) });
  const r = await nodeAsync(ACTION, { env: envFor(pr, null) });
  assert.equal(r.code, 0);
  assert.match(r.out, /::warning title=baseload::Could not post the pull request comment/);
});

test('without a pull request it reports the current numbers', async () => {
  const dir = repo({ 'CLAUDE.md': P, 'AGENTS.md': P });
  const work = tmpDir();
  const event = path.join(work, 'event.json');
  fs.writeFileSync(event, JSON.stringify({ ref: 'refs/heads/main' }));
  const summary = path.join(work, 's.md');
  const r = await nodeAsync(ACTION, { env: { GITHUB_WORKSPACE: dir, GITHUB_EVENT_PATH: event, GITHUB_STEP_SUMMARY: summary, INPUT_MODE: 'strict', INPUT_COMMENT: 'on-change' } });
  assert.equal(r.code, 0, r.out);
  assert.ok(fs.readFileSync(summary, 'utf8').includes('| Agent | Always loaded | On demand | Budget | |'));
  assert.match(r.out, /Claude Code: [\d,]+ tokens always loaded/);
});

test('action.yml declares the inputs the code reads', () => {
  const yml = fs.readFileSync(path.join(ROOT, 'action.yml'), 'utf8');
  const code = fs.readFileSync(ACTION, 'utf8');
  for (const name of ['budget', 'max-increase', 'comment', 'mode', 'working-directory', 'github-token']) {
    assert.ok(new RegExp(`^  ${name}:`, 'm').test(yml), `${name} in action.yml`);
    assert.ok(code.includes(`'${name}'`), `${name} read by the action`);
  }
  assert.match(yml, /main: 'action\/index\.js'/);
});
