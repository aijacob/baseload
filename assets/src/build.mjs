#!/usr/bin/env node
// Regenerate the images in assets/ from the sources in this folder.
// Needs Chrome and rsvg-convert on the PATH (set CHROME to override).
//
//   node assets/src/build.mjs
//
// report.png is rendered from the real output of the CLI on the test
// fixture, so the image cannot drift from what the tool prints.

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..', '..');
const assets = path.resolve(here, '..');
const chrome = process.env.CHROME || 'google-chrome';

function shot(html, out, width, height, scale) {
  execFileSync(
    chrome,
    ['--headless=new', '--no-sandbox', '--hide-scrollbars', `--force-device-scale-factor=${scale}`, `--window-size=${width},${height}`, `--screenshot=${out}`, pathToFileURL(html).href],
    { stdio: 'ignore' },
  );
  console.log('wrote', path.relative(root, out));
}

// ---- logo first: the other images use it ----------------------------------
execFileSync('python3', [path.join(here, 'logo.py')], { stdio: 'ignore' });

// ---- report.png, from live CLI output -------------------------------------
const ansi = execFileSync(process.execPath, [path.join(root, 'bin', 'baseload.js'), path.join(root, 'test', 'fixtures', 'full'), '--agent', 'claude-code', '--agent', 'cursor', '--budget', '600', '--top', '3'], {
  encoding: 'utf8',
  env: { ...process.env, FORCE_COLOR: '1', NO_COLOR: '' },
});
const CLASS = { 1: 'b', 2: 'd', 31: 'r', 32: 'g', 33: 'y', 36: 'c' };
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const body = esc(ansi.replace(/\s+$/, ''))
  .replace(/\u001b\[(\d+)m/g, (_, code) => (code === '0' ? '</span>' : `<span class="${CLASS[code] || ''}">`));
const lines = body.split('\n').length;
const LINE = 23;
const height = 58 + 28 + lines * LINE + 30;
const reportHtml = path.join(here, 'report.generated.html');
fs.writeFileSync(
  reportHtml,
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><link rel="stylesheet" href="common.css"><style>
body{width:1000px;height:${height}px;overflow:hidden;background:#0F1115}
.win{margin:0;height:${height}px;background:#15181E;border:1px solid #262A33;border-radius:14px;overflow:hidden}
.bar{height:44px;display:flex;align-items:center;gap:8px;padding:0 18px;border-bottom:1px solid #262A33}
.dot{width:12px;height:12px;border-radius:6px;background:#2F343E}
.ttl{margin-left:12px;font-family:'JetBrains Mono',monospace;font-size:13px;color:#8A8F98}
pre{font-family:'JetBrains Mono',monospace;font-size:14.5px;line-height:${LINE}px;padding:22px 24px;color:#DCD7CC;white-space:pre}
.b{color:#F3EEE3;font-weight:700}.d{color:#8A8F98}.r{color:#FF6369}.g{color:#3DD68C}.y{color:#F5A524}.c{color:#70B8FF}
</style></head><body><div class="win"><div class="bar"><span class="dot"></span><span class="dot"></span><span class="dot"></span><span class="ttl">baseload --agent claude-code --agent cursor --budget 600 --top 3</span></div><pre>${body}</pre></div></body></html>`,
);
shot(reportHtml, path.join(assets, 'report.png'), 1000, height, 2);
fs.rmSync(reportHtml);

// ---- pr-comment.png, from a real diff ----------------------------------------
{
  const os = await import('node:os');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'baseload-pr-'));
  fs.cpSync(path.join(root, 'test', 'fixtures', 'full'), tmp, { recursive: true });
  const g = (...a) => execFileSync('git', ['-C', tmp, '-c', 'user.name=x', '-c', 'user.email=x@x', '-c', 'commit.gpgsign=false', ...a], { stdio: 'ignore' });
  g('init', '-q', '-b', 'main');
  g('add', '-A');
  g('commit', '-q', '-m', 'base');
  fs.writeFileSync(path.join(tmp, '.baseload.json'), JSON.stringify({ budget: { 'claude-code': 800, codex: 500 }, maxIncrease: 500 }));
  const claude = fs.readFileSync(path.join(tmp, 'CLAUDE.md'), 'utf8').replace('@docs/missing-guide.md\n', '');
  fs.writeFileSync(
    path.join(tmp, 'CLAUDE.md'),
    `${claude}\n## Release process\n\n1. Make sure \`main\` is green, then run \`pnpm changeset version\` and commit the result.\n2. Tag the commit as \`vX.Y.Z\` and push the tag. The release workflow builds the images.\n3. Watch the canary dashboard for ten minutes. Roll back with \`pnpm release:rollback\` on any error spike.\n4. Post the changelog in #releases and close the milestone.\n\n## Database migrations\n\nCreate migrations with \`pnpm db:generate\`. Never edit a migration that has shipped. Every migration needs a down step, and every down step needs a test in \`packages/api/test/migrations\`. Run \`pnpm db:check\` before opening a pull request, because CI rejects drift between the schema file and the migration folder.\n`,
  );
  fs.writeFileSync(path.join(tmp, '.claude', 'rules', 'api.md'), '# API rules\n\nEvery route needs a Zod schema and an integration test. Return problem+json errors. Never log request bodies.\n');
  let raw;
  try {
    raw = execFileSync(process.execPath, [path.join(root, 'bin', 'baseload.js'), 'diff', 'HEAD', '--json', '--agent', 'claude-code', '--agent', 'codex'], { cwd: tmp, encoding: 'utf8' });
  } catch (e) {
    raw = e.stdout;
  }
  fs.rmSync(tmp, { recursive: true, force: true });
  const d = JSON.parse(raw);
  const n = (x) => x.toLocaleString('en-US');
  const sign = (x) => (x > 0 ? `+${n(x)}` : x < 0 ? `-${n(-x)}` : '0');
  const rows = d.agents
    .map((a) => {
      const b = d.report.budget.rows.find((r) => r.id === a.id);
      const verdict = b.over ? `<span class="bad">over by ${n(b.over)}</span>` : '<span class="good">ok</span>';
      return `<tr><td>${a.label}</td><td class="n">${n(a.before)}</td><td class="n">${n(a.after)}</td><td class="n">${a.delta ? `<span class="up">${sign(a.delta)}</span>` : '0'}</td><td class="n">${n(b.budget)}</td><td>${verdict}</td></tr>`;
    })
    .join('');
  const changes = d.agents
    .flatMap((a) => a.changes)
    .map((c) => `<tr><td class="n">${sign(c.delta)}</td><td><code>${c.path}</code></td><td>${c.status}</td></tr>`)
    .join('');
  const html = fs
    .readFileSync(path.join(here, 'pr.html.tpl'), 'utf8')
    .replace('{{LEAD}}', 'This change adds to what agents load before the first prompt.')
    .replace('{{ROWS}}', rows)
    .replace('{{CHANGES}}', changes);
  const prHtml = path.join(here, 'pr.generated.html');
  fs.writeFileSync(prHtml, html);
  shot(prHtml, path.join(assets, 'pr-comment.png'), 1000, 560, 2);
  fs.rmSync(prHtml);
}

// ---- hero and social preview ----------------------------------------------
shot(path.join(here, 'hero.html'), path.join(assets, 'hero.png'), 1280, 640, 2);
shot(path.join(here, 'hero.html'), path.join(assets, 'social-preview.png'), 1280, 640, 1);

// ---- plugin icon -----------------------------------------------------------
execFileSync('rsvg-convert', ['-w', '512', '-h', '512', path.join(assets, 'logo.svg'), '-o', path.join(root, '.claude-plugin', 'icon.png')]);
console.log('wrote .claude-plugin/icon.png');
