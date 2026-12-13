// GitHub Action entry. No dependencies: it uses the library in ../src,
// git from the runner, and fetch for the pull request comment.

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { gitTry, locateProject } from '../src/fs.js';
import { MARKER, renderDiffMd, renderReportMd } from '../src/report/markdown.js';
import { analyze, compare } from '../src/run.js';
import { fmt } from '../src/tokens.js';

const env = process.env;
const input = (name, fallback = '') => {
  const v = env[`INPUT_${name.toUpperCase()}`];
  return v == null || v.trim() === '' ? fallback : v.trim();
};
const esc = (s) => String(s).replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
const log = (s) => process.stdout.write(`${s}\n`);

function numberInput(name) {
  const raw = input(name);
  if (!raw) return null;
  const n = Number(raw.replace(/[,_]/g, ''));
  if (!Number.isFinite(n) || n < 0) throw new Error(`input "${name}" must be a number of tokens, got "${raw}"`);
  return Math.round(n);
}

async function github(method, url, token, body) {
  const res = await fetch(url, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'baseload',
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) throw new Error(`${method} ${new URL(url).pathname} returned ${res.status}`);
  return res.status === 204 ? null : res.json();
}

async function upsertComment({ api, repo, number, token, body, onlyIfExists }) {
  let existing = null;
  for (let page = 1; page <= 5 && !existing; page++) {
    const list = await github('GET', `${api}/repos/${repo}/issues/${number}/comments?per_page=100&page=${page}`, token);
    existing = list.find((c) => typeof c.body === 'string' && c.body.includes(MARKER)) || null;
    if (list.length < 100) break;
  }
  if (existing) {
    await github('PATCH', `${api}/repos/${repo}/issues/comments/${existing.id}`, token, { body });
    return 'updated';
  }
  if (onlyIfExists) return 'skipped';
  await github('POST', `${api}/repos/${repo}/issues/${number}/comments`, token, { body });
  return 'created';
}

async function main() {
  const mode = input('mode', 'strict');
  const commentMode = input('comment', 'on-change');
  if (!['strict', 'warn'].includes(mode)) throw new Error(`input "mode" must be "strict" or "warn", got "${mode}"`);
  if (!['on-change', 'always', 'never'].includes(commentMode))
    throw new Error(`input "comment" must be "on-change", "always" or "never", got "${commentMode}"`);
  const budget = numberInput('budget');
  const maxIncrease = numberInput('max-increase');

  const workspace = env.GITHUB_WORKSPACE || process.cwd();
  const project = locateProject(path.resolve(workspace, input('working-directory', '.')));

  let event = {};
  try {
    if (env.GITHUB_EVENT_PATH) event = JSON.parse(fs.readFileSync(env.GITHUB_EVENT_PATH, 'utf8'));
  } catch {
    event = {};
  }
  const pr = event.pull_request || null;

  let report;
  let diff = null;
  let markdown;

  const baseSha = pr && pr.base && pr.base.sha;
  if (baseSha && project.isGit) {
    const have = () => gitTry(project.root, ['cat-file', '-e', `${baseSha}^{commit}`]) !== null;
    if (!have()) {
      try {
        execFileSync('git', ['-C', project.root, 'fetch', '--no-tags', '--depth=1', 'origin', baseSha], { stdio: 'ignore' });
      } catch {
        /* handled below */
      }
    }
    if (have()) {
      diff = compare({ root: project.root, from: project.from, base: baseSha, mergeBase: false, budget, maxIncrease });
      diff.base = (pr.base.ref ? `${pr.base.ref} ` : '') + `(${baseSha.slice(0, 7)})`;
      report = diff.report;
      markdown = renderDiffMd(diff);
    } else {
      log(`::warning title=baseload::Could not fetch the base commit ${baseSha.slice(0, 7)}, so there is no before and after. Reporting current numbers only.`);
    }
  }
  if (!report) {
    report = analyze({ root: project.root, from: project.from, budget });
    markdown = renderReportMd(report);
  }

  for (const w of report.warnings) log(`::warning title=baseload::${esc(`.baseload.json: ${w}`)}`);
  for (const f of report.findings) {
    if (f.level !== 'error') continue;
    log(`::error file=${esc(f.path)}${f.line ? `,line=${f.line}` : ''},title=baseload::${esc(f.message)}`);
  }
  for (const r of report.budget.rows)
    if (r.over) log(`::error title=baseload::${esc(`${r.label} loads ${fmt(r.always)} tokens before the first prompt, budget ${fmt(r.budget)} (over by ${fmt(r.over)}).`)}`);
  if (diff)
    for (const v of diff.violations)
      log(`::error title=baseload::${esc(`${v.label} grew by ${fmt(v.delta)} always-loaded tokens, more than the ${fmt(v.limit)} allowed per change.`)}`);

  const errors = report.findings.filter((f) => f.level === 'error').length;
  const ok = (diff ? diff.ok : report.budget.ok) && errors === 0;

  if (env.GITHUB_STEP_SUMMARY) fs.appendFileSync(env.GITHUB_STEP_SUMMARY, `${markdown}\n`);
  if (env.GITHUB_OUTPUT) {
    const tokens = Object.fromEntries(report.agents.map((a) => [a.id, a.always]));
    fs.appendFileSync(env.GITHUB_OUTPUT, `ok=${ok}\ntokens=${JSON.stringify(tokens)}\n`);
  }

  for (const a of report.agents) log(`${a.label}: ${fmt(a.always)} tokens always loaded`);

  const token = input('github-token');
  if (pr && pr.number && commentMode !== 'never' && token && env.GITHUB_REPOSITORY) {
    const moved = diff ? diff.agents.some((a) => a.delta !== 0) : false;
    const worthSaying = commentMode === 'always' || moved || !ok;
    try {
      const res = await upsertComment({
        api: env.GITHUB_API_URL || 'https://api.github.com',
        repo: env.GITHUB_REPOSITORY,
        number: pr.number,
        token,
        body: markdown,
        onlyIfExists: !worthSaying,
      });
      log(`Pull request comment ${res}.`);
    } catch (e) {
      log(`::warning title=baseload::${esc(`Could not post the pull request comment (${e.message}). The job needs "pull-requests: write", and pull requests from forks get a read-only token.`)}`);
    }
  }

  if (!ok && mode === 'strict') process.exitCode = 1;
}

main().catch((e) => {
  log(`::error title=baseload::${esc(e && e.message ? e.message : String(e))}`);
  process.exitCode = 2;
});
