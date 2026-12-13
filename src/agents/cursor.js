// Cursor load model.
//
// Rule files live in .cursor/rules. Frontmatter decides how each one loads:
//
//   alwaysApply: true                 the whole rule, in every request
//   globs set                         the whole rule, when a matching file is in context
//   description only                  the description always, the rule when the agent asks for it
//   none of the above                 only when you @-mention the rule
//
// Also read: a root AGENTS.md (always), nested AGENTS.md files (when working
// in that directory) and the legacy .cursorrules file (always).
//
// A rule file without any frontmatter is counted as on demand. Rules in a
// nested .cursor/rules folder are counted as on demand for that folder.

import { parseFrontmatter, toList } from '../frontmatter.js';
import { Collector, baseName, countLines, dirPrefix } from './common.js';

export const id = 'cursor';
export const label = 'Cursor';

export function detect(files) {
  return files.some((f) => f === '.cursorrules' || /(^|\/)\.cursor\/rules\/.+\.(mdc|md)$/.test(f));
}

export function scan(ctx) {
  const c = new Collector(id, label, ctx);
  const { fs } = ctx;
  const files = fs.list();

  if (fs.isFile('AGENTS.md')) {
    const t = fs.read('AGENTS.md');
    if (t && t.trim()) c.add({ path: 'AGENTS.md', load: 'always', text: t, reason: 'root AGENTS.md, applied to every request' });
  }
  if (fs.isFile('.cursorrules')) {
    const t = fs.read('.cursorrules');
    if (t && t.trim()) c.add({ path: '.cursorrules', load: 'always', text: t, reason: 'legacy rules file, applied to every request' });
  }

  for (const f of files) {
    const m = /^(.*\/)?\.cursor\/rules\/.+\.(mdc|md)$/.exec(f);
    if (!m) continue;
    const raw = fs.read(f);
    if (raw == null || !raw.trim()) continue;
    const { data, body, hasFrontmatter } = parseFrontmatter(raw);
    const nested = m[1] || '';
    const globs = toList(data.globs);
    const desc = typeof data.description === 'string' ? data.description.trim() : '';
    const lines = countLines(raw);

    if (nested) {
      c.add({ path: f, load: 'on-demand', text: body, reason: `nested rule, applies when working in ${nested}`, scope: globs, rawLines: lines });
    } else if (data.alwaysApply === true) {
      c.add({ path: f, load: 'always', text: body, reason: 'alwaysApply: true, in every request', rawLines: lines });
    } else if (globs.length) {
      c.add({ path: f, load: 'on-demand', text: body, reason: 'attached when a matching file is in context', scope: globs, rawLines: lines });
    } else if (desc) {
      c.add({ path: f, part: 'listing', load: 'always', text: desc, reason: 'rule description, shown so the agent can pull the rule in', rawLines: 1 });
      c.add({ path: f, load: 'on-demand', text: body, reason: 'loads when the agent decides the rule is relevant', rawLines: lines });
    } else {
      c.add({
        path: f,
        load: 'on-demand',
        text: body,
        reason: hasFrontmatter ? 'manual rule, only when you @-mention it' : 'no frontmatter, counted as manual',
        rawLines: lines,
      });
    }
  }

  for (const f of files) {
    if (baseName(f) !== 'AGENTS.md' || f === 'AGENTS.md' || f.startsWith('~/')) continue;
    const dir = dirPrefix(f);
    if (/(^|\/)\.claude\/$/.test(dir)) continue;
    const t = fs.read(f);
    if (t && t.trim()) c.add({ path: f, load: 'on-demand', text: t, reason: `applies when working in ${dir}` });
  }

  c.skip('the system prompt and built-in tool definitions');
  c.skip('user rules and team rules set in the Cursor app');
  return c.result();
}
