// Two read-only views of a project: the working tree, and any git ref.
// Both speak forward-slash paths relative to the project root, so every
// agent model runs unchanged against either one.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const SKIP_DIRS = new Set([
  '.git',
  '.hg',
  '.svn',
  'node_modules',
  'bower_components',
  '.pnpm-store',
  '.yarn',
  'dist',
  'build',
  'out',
  'target',
  'vendor',
  '.venv',
  'venv',
  '__pycache__',
  '.next',
  '.nuxt',
  '.turbo',
  '.cache',
  '.gradle',
  '.terraform',
  'coverage',
  'Pods',
]);

const MAX_BYTES = 5 * 1024 * 1024;

const toPosix = (p) => (path.sep === '/' ? p : p.split(path.sep).join('/'));
const stripBom = (s) => (s.charCodeAt(0) === 0xfeff ? s.slice(1) : s);

function skipped(rel) {
  for (const seg of rel.split('/')) if (SKIP_DIRS.has(seg)) return true;
  return false;
}

/**
 * @typedef {object} ProjectFS
 * @property {string} label          "working tree" or the ref name
 * @property {() => string[]} list   every file path, root-relative
 * @property {(rel: string) => boolean} isFile
 * @property {(rel: string) => string | null} read
 * @property {(rel: string) => string | null} canonical  real path after symlinks, or null when it points outside the project
 */

/**
 * @param {string} root absolute directory
 * @param {{ only?: string[], followLinks?: boolean }} [opts] `only` limits the walk to these top-level names
 * @returns {ProjectFS}
 */
export function workingTreeFS(root, opts = {}) {
  const only = opts.only ? new Set(opts.only) : null;
  const abs = path.resolve(root);
  let real;
  try {
    real = fs.realpathSync(abs);
  } catch {
    real = abs;
  }
  let listing = null;

  function walk() {
    const out = [];
    const seenDirs = new Set([real]);
    const stack = [''];
    while (stack.length) {
      const rel = stack.pop();
      let entries;
      try {
        entries = fs.readdirSync(path.join(abs, rel), { withFileTypes: true });
      } catch {
        continue;
      }
      for (const e of entries) {
        if (only && !rel && !only.has(e.name)) continue;
        const childRel = rel ? `${rel}/${e.name}` : e.name;
        if (e.isDirectory()) {
          if (!SKIP_DIRS.has(e.name)) stack.push(childRel);
        } else if (e.isFile()) {
          out.push(childRel);
        } else if (e.isSymbolicLink()) {
          let st;
          let target;
          try {
            target = fs.realpathSync(path.join(abs, childRel));
            st = fs.statSync(target);
          } catch {
            continue;
          }
          if (st.isFile()) out.push(childRel);
          // Linked directories are followed only inside agent config folders
          // (shared rules and skills are commonly linked in), never elsewhere.
          else if (
            st.isDirectory() &&
            (opts.followLinks || /(^|\/)\.(claude|cursor|github)\//.test(`${childRel}/`)) &&
            !seenDirs.has(target)
          ) {
            seenDirs.add(target);
            stack.push(childRel);
          }
        }
      }
    }
    return out.sort();
  }

  return {
    label: 'working tree',
    root: abs,
    list() {
      if (!listing) listing = walk();
      return listing;
    },
    isFile(rel) {
      try {
        return fs.statSync(path.join(abs, rel)).isFile();
      } catch {
        return false;
      }
    },
    read(rel) {
      try {
        const p = path.join(abs, rel);
        const st = fs.statSync(p);
        if (!st.isFile() || st.size > MAX_BYTES) return null;
        return stripBom(fs.readFileSync(p, 'utf8'));
      } catch {
        return null;
      }
    },
    canonical(rel) {
      try {
        const r = fs.realpathSync(path.join(abs, rel));
        const out = toPosix(path.relative(real, r));
        if (out.startsWith('..') || path.isAbsolute(out)) return null;
        return out;
      } catch {
        return rel;
      }
    },
  };
}

function git(root, args, opts = {}) {
  return execFileSync('git', ['-C', root, ...args], {
    encoding: opts.encoding === undefined ? 'utf8' : opts.encoding,
    maxBuffer: 256 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
}

/** Run git and return trimmed stdout, or null when it fails. */
export function gitTry(root, args) {
  try {
    return git(root, args).trim();
  } catch {
    return null;
  }
}

/**
 * @param {string} root absolute directory inside a git repository
 * @param {string} ref  any commit-ish
 * @returns {ProjectFS}
 */
export function gitRefFS(root, ref) {
  const abs = path.resolve(root);
  const sha = gitTry(abs, ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`]);
  if (!sha) {
    const err = new Error(`cannot find git ref "${ref}". Fetch it first, for example: git fetch origin ${ref.replace(/^origin\//, '')}`);
    err.code = 'BAD_REF';
    throw err;
  }
  /** @type {Map<string, { mode: string, sha: string }>} */
  const tree = new Map();
  const raw = git(abs, ['ls-tree', '-r', '-z', sha]);
  for (const rec of raw.split('\0')) {
    if (!rec) continue;
    const tab = rec.indexOf('\t');
    const [mode, type, blob] = rec.slice(0, tab).split(' ');
    if (type !== 'blob') continue;
    const p = rec.slice(tab + 1);
    if (!skipped(p)) tree.set(p, { mode, sha: blob });
  }
  const cache = new Map();
  /** Paths reached through a linked directory -> where the file really is. */
  const aliases = new Map();

  function blob(p) {
    const e = tree.get(p);
    if (!e) return null;
    if (cache.has(e.sha)) return cache.get(e.sha);
    let text = null;
    try {
      const buf = git(abs, ['cat-file', 'blob', e.sha], { encoding: null });
      if (buf.length <= MAX_BYTES) text = stripBom(buf.toString('utf8'));
    } catch {
      text = null;
    }
    cache.set(e.sha, text);
    return text;
  }

  function canonical(rel) {
    let cur = aliases.get(rel) || rel;
    for (let hops = 0; hops < 8; hops++) {
      const e = tree.get(cur);
      if (!e) return cur === rel ? rel : null;
      if (e.mode !== '120000') return cur;
      const target = blob(cur);
      if (!target) return null;
      const next = path.posix.normalize(path.posix.join(path.posix.dirname(cur), target.trim()));
      if (next.startsWith('..') || path.posix.isAbsolute(next)) return null;
      cur = next;
    }
    return null;
  }

  // Linked directories inside agent config folders are followed, the same
  // way the working-tree view follows them, so both views list the same files.
  const CONFIG_DIR = /(^|\/)\.(claude|cursor|github)\//;
  const linkedDirs = new Set();
  const allPaths = [...tree.keys()];
  let pending = allPaths.filter((p) => tree.get(p).mode === '120000' && CONFIG_DIR.test(`${p}/`)).map((p) => ({ shown: p, real: p }));
  for (let round = 0; round < 4 && pending.length; round++) {
    const next = [];
    for (const { shown, real } of pending) {
      const target = blob(real);
      if (!target) continue;
      const dir = path.posix.normalize(path.posix.join(path.posix.dirname(real), target.trim()));
      if (dir.startsWith('..') || path.posix.isAbsolute(dir) || tree.has(dir)) continue;
      const prefix = `${dir}/`;
      let any = false;
      for (const p of allPaths) {
        if (!p.startsWith(prefix)) continue;
        any = true;
        const alias = `${shown}/${p.slice(prefix.length)}`;
        if (aliases.has(alias) || tree.has(alias)) continue;
        aliases.set(alias, p);
        if (tree.get(p).mode === '120000') next.push({ shown: alias, real: p });
      }
      if (any) linkedDirs.add(shown);
    }
    pending = next;
  }

  return {
    label: ref,
    root: abs,
    sha,
    list() {
      return [...allPaths.filter((p) => !linkedDirs.has(p)), ...[...aliases.keys()].filter((p) => !linkedDirs.has(p))].sort();
    },
    isFile(rel) {
      const c = canonical(rel);
      return c != null && tree.has(c) && tree.get(c).mode !== '120000';
    },
    read(rel) {
      const c = canonical(rel);
      if (c == null) return null;
      const e = tree.get(c);
      if (!e || e.mode === '120000') return null;
      return blob(c);
    },
    canonical,
  };
}

/**
 * Hide ignored paths from an existing view.
 * @param {ProjectFS} base
 * @param {(p: string) => boolean} ignored
 * @returns {ProjectFS}
 */
export function withIgnore(base, ignored) {
  let listing = null;
  return {
    ...base,
    list() {
      if (!listing) listing = base.list().filter((p) => !ignored(p));
      return listing;
    },
    isFile: (rel) => !ignored(rel) && base.isFile(rel),
    read: (rel) => (ignored(rel) ? null : base.read(rel)),
    canonical: base.canonical,
  };
}

/**
 * Add other directories to a view under a path prefix, for example the
 * user's ~/.claude folder as "~/.claude/".
 * @param {ProjectFS} base
 * @param {{ prefix: string, fs: ProjectFS }[]} mounts
 * @returns {ProjectFS}
 */
export function mountFS(base, mounts) {
  const find = (rel) => mounts.find((m) => rel.startsWith(m.prefix));
  let listing = null;
  return {
    ...base,
    list() {
      if (!listing) {
        listing = base.list().slice();
        for (const m of mounts) for (const f of m.fs.list()) listing.push(m.prefix + f);
      }
      return listing;
    },
    isFile(rel) {
      const m = find(rel);
      return m ? m.fs.isFile(rel.slice(m.prefix.length)) : base.isFile(rel);
    },
    read(rel) {
      const m = find(rel);
      return m ? m.fs.read(rel.slice(m.prefix.length)) : base.read(rel);
    },
    canonical(rel) {
      const m = find(rel);
      if (!m) return base.canonical(rel);
      const c = m.fs.canonical(rel.slice(m.prefix.length));
      return c == null ? null : m.prefix + c;
    },
  };
}

/**
 * The user-level folders agents read in every project.
 * @param {NodeJS.ProcessEnv} [env]
 */
export function userMounts(env = process.env) {
  const home = os.homedir();
  const claude = env.CLAUDE_CONFIG_DIR || path.join(home, '.claude');
  const codex = env.CODEX_HOME || path.join(home, '.codex');
  return [
    {
      prefix: '~/.claude/',
      fs: workingTreeFS(claude, { only: ['CLAUDE.md', 'rules', 'skills', 'agents', 'commands'], followLinks: true }),
    },
    { prefix: '~/.codex/', fs: workingTreeFS(codex, { only: ['AGENTS.md', 'AGENTS.override.md'] }) },
  ];
}

/**
 * An in-memory view, used by tests and by the library API.
 * @param {Record<string, string>} files
 * @param {Record<string, string>} [links] symlink path -> target path
 * @returns {ProjectFS}
 */
export function memoryFS(files, links = {}) {
  const canonical = (rel) => {
    let cur = rel;
    for (let i = 0; i < 8 && cur in links; i++) cur = links[cur];
    return cur;
  };
  return {
    label: 'memory',
    root: null,
    list: () => [...Object.keys(files), ...Object.keys(links)].sort(),
    isFile: (rel) => canonical(rel) in files,
    read: (rel) => (canonical(rel) in files ? files[canonical(rel)] : null),
    canonical,
  };
}

/**
 * Work out the project root and the directory the agent starts in.
 * Inside a git repository the root is the repository root and `from` is
 * where you ran the command, because agents load instructions from the
 * start directory and its ancestors.
 * @param {string} cwd
 * @returns {{ root: string, from: string, isGit: boolean }}
 */
export function locateProject(cwd) {
  const abs = path.resolve(cwd);
  const top = gitTry(abs, ['rev-parse', '--show-toplevel']);
  if (!top) return { root: abs, from: '', isGit: false };
  // Ask git for the subfolder instead of comparing paths: on Windows the
  // same folder can be spelled two ways (C:\Users\RUNNER~1 and
  // C:/Users/runneradmin), and on macOS /var is /private/var.
  const prefix = gitTry(abs, ['rev-parse', '--show-prefix']);
  let root = path.resolve(top);
  try {
    root = fs.realpathSync.native(root);
  } catch {
    /* keep what git said */
  }
  const from = (prefix || '').replace(/\\/g, '/').replace(/\/+$/, '');
  return { root, from, isGit: true };
}
