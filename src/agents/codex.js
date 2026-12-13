// Codex load model.
//
// Source: OpenAI's "Custom instructions with AGENTS.md" guide (read 2026-12).
//
//   - Codex walks from the project root down to the directory it starts in.
//   - In each directory it takes AGENTS.override.md, else AGENTS.md. At most
//     one file per directory, empty files are skipped.
//   - Files are joined root first. Once the combined size reaches
//     project_doc_max_bytes (32 KiB by default) Codex stops adding files.
//   - AGENTS.md files below the start directory are not loaded.
//   - ~/.codex/AGENTS.override.md or ~/.codex/AGENTS.md applies everywhere.

import { Collector, baseName, chainDirs, dirPrefix, underFrom } from './common.js';

export const id = 'codex';
export const label = 'Codex';

export const CODEX_LIMIT = 32 * 1024;
const USER = '~/.codex/';

export function detect(files) {
  return files.some((f) => !f.startsWith('~/') && /(^|\/)AGENTS(\.override)?\.md$/.test(f) && !/(^|\/)\.claude\//.test(f));
}

export function scan(ctx) {
  const c = new Collector(id, label, ctx);
  const { fs, from } = ctx;
  const files = fs.list();
  const chain = chainDirs(from);
  const startDir = chain[chain.length - 1];
  const nonEmpty = (p) => {
    const t = fs.read(p);
    return t != null && t.trim() ? t : null;
  };

  if (ctx.user) {
    for (const n of ['AGENTS.override.md', 'AGENTS.md']) {
      const t = nonEmpty(USER + n);
      if (t) {
        c.add({ path: USER + n, load: 'always', text: t, reason: 'global instructions, every project' });
        break;
      }
    }
  }

  let bytes = 0;
  let cutAt = null;
  const picked = new Set();
  for (const d of chain) {
    const override = nonEmpty(`${d}AGENTS.override.md`);
    const main = nonEmpty(`${d}AGENTS.md`);
    const path = override ? `${d}AGENTS.override.md` : main ? `${d}AGENTS.md` : null;
    if (!path) continue;
    const text = override || main;
    picked.add(path);
    if (override && main) c.note('codex-shadowed', { path: `${d}AGENTS.md`, by: path, text: main });
    const added = c.add({
      path,
      load: 'always',
      text,
      reason: `project instructions${d !== startDir ? ', above the start directory' : ''}`,
    });
    if (added) {
      bytes += Buffer.byteLength(text, 'utf8') + (bytes ? 2 : 0);
      if (bytes > CODEX_LIMIT && !cutAt) cutAt = path;
    }
  }
  if (cutAt) c.note('codex-limit', { path: cutAt, bytes, limit: CODEX_LIMIT });

  for (const f of files) {
    if (f.startsWith('~/') || picked.has(f) || !underFrom(f, from)) continue;
    const name = baseName(f);
    if (name !== 'AGENTS.md' && name !== 'AGENTS.override.md') continue;
    const dir = dirPrefix(f);
    if (chain.includes(dir) || /(^|\/)\.claude\/$/.test(dir)) continue;
    if (name === 'AGENTS.md' && fs.isFile(`${dir}AGENTS.override.md`) && nonEmpty(`${dir}AGENTS.override.md`)) continue;
    const text = nonEmpty(f);
    if (text) c.add({ path: f, load: 'on-demand', text, reason: `only when Codex starts in ${dir} or below` });
  }

  c.skip('the system prompt and built-in tool definitions');
  if (!ctx.user) c.skip('global instructions in ~/.codex (add --user to include yours)');
  return c.result();
}
