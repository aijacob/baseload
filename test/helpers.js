import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const FIXTURE = path.join(ROOT, 'test', 'fixtures', 'full');
export const BIN = path.join(ROOT, 'bin', 'baseload.js');

export function tmpDir(prefix = 'baseload-') {
  return fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));
}

export function write(dir, files) {
  for (const [rel, text] of Object.entries(files)) {
    const p = path.join(dir, rel);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, text);
  }
}

export function git(dir, ...args) {
  return execFileSync('git', ['-C', dir, '-c', 'commit.gpgsign=false', '-c', 'core.autocrlf=false', ...args], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

/** A git repository with one commit containing `files`. */
export function repo(files) {
  const dir = tmpDir();
  git(dir, 'init', '-q', '-b', 'main');
  git(dir, 'config', 'user.name', 'Test');
  git(dir, 'config', 'user.email', 'test@example.com');
  write(dir, files);
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', 'first');
  return dir;
}

export function commitAll(dir, message = 'change') {
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', message);
}

/** Run the CLI in-process and capture output. */
export async function cli(args, opts = {}) {
  const { run } = await import('../src/cli.js');
  let out = '';
  let err = '';
  const code = run(args, {
    stdout: (s) => (out += s),
    stderr: (s) => (err += s),
    cwd: opts.cwd || ROOT,
    env: opts.env || {},
    isTTY: false,
  });
  return { code, out, err };
}

export function node(script, { input = '', env = {}, cwd = ROOT, args = [] } = {}) {
  const r = spawnSync(process.execPath, [script, ...args], { input, cwd, env: { ...process.env, ...env }, encoding: 'utf8' });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

export const entry = (agent, p, part = 'full') => agent.entries.find((e) => e.path === p && e.part === part);

export function nodeAsync(script, { env = {}, cwd = ROOT } = {}) {
  return new Promise((resolve) => {
    import('node:child_process').then(({ spawn }) => {
      const child = spawn(process.execPath, [script], { cwd, env: { ...process.env, ...env } });
      let out = '';
      let err = '';
      child.stdout.on('data', (d) => (out += d));
      child.stderr.on('data', (d) => (err += d));
      child.on('close', (code) => resolve({ code, out, err }));
    });
  });
}
