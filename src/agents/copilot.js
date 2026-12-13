// GitHub Copilot load model.
//
// Source: GitHub Docs, "Adding repository custom instructions" and
// "Support for different types of custom instructions" (read 2026-12).
//
//   - .github/copilot-instructions.md is sent with every request.
//   - .github/instructions/**/*.instructions.md apply to files matching the
//     `applyTo` globs. A file whose applyTo is ** or **/* applies everywhere.
//     When both kinds match, both are used.
//   - Agent instructions: AGENTS.md anywhere in the repository, the nearest
//     one wins for the files being worked on. Without any AGENTS.md, a root
//     CLAUDE.md or GEMINI.md is read instead (cloud agent and CLI).

import { parseFrontmatter, toList } from '../frontmatter.js';
import { Collector, baseName, countLines, dirPrefix } from './common.js';

export const id = 'copilot';
export const label = 'GitHub Copilot';

export function detect(files) {
  return files.some((f) => f === '.github/copilot-instructions.md' || /^\.github\/instructions\/.+\.instructions\.md$/.test(f));
}

const EVERYWHERE = new Set(['**', '**/*', '**/**']);

export function scan(ctx) {
  const c = new Collector(id, label, ctx);
  const { fs } = ctx;
  const files = fs.list();

  const main = fs.read('.github/copilot-instructions.md');
  if (main && main.trim())
    c.add({ path: '.github/copilot-instructions.md', load: 'always', text: main, reason: 'repository instructions, sent with every request' });

  for (const f of files) {
    if (!/^\.github\/instructions\/.+\.instructions\.md$/.test(f)) continue;
    const raw = fs.read(f);
    if (raw == null || !raw.trim()) continue;
    const { data, body } = parseFrontmatter(raw);
    const applyTo = toList(data.applyTo);
    const lines = countLines(raw);
    if (applyTo.some((g) => EVERYWHERE.has(g))) {
      c.add({ path: f, load: 'always', text: body, reason: `applyTo "${applyTo.find((g) => EVERYWHERE.has(g))}" matches every file`, rawLines: lines });
    } else if (applyTo.length) {
      c.add({ path: f, load: 'on-demand', text: body, reason: 'path-specific, applies to matching files', scope: applyTo, rawLines: lines });
    } else {
      c.add({ path: f, load: 'on-demand', text: body, reason: 'no applyTo, not applied automatically', rawLines: lines });
    }
  }

  const agentFiles = files.filter((f) => baseName(f) === 'AGENTS.md' && !f.startsWith('~/') && !/(^|\/)\.claude\//.test(f));
  if (agentFiles.length) {
    for (const f of agentFiles) {
      const t = fs.read(f);
      if (!t || !t.trim()) continue;
      if (f === 'AGENTS.md') c.add({ path: f, load: 'always', text: t, reason: 'agent instructions for the whole repository' });
      else c.add({ path: f, load: 'on-demand', text: t, reason: `nearest AGENTS.md when working in ${dirPrefix(f)}` });
    }
  } else {
    for (const alt of ['CLAUDE.md', 'GEMINI.md']) {
      const t = fs.read(alt);
      if (t && t.trim()) {
        c.add({ path: alt, load: 'always', text: t, reason: 'read by the cloud agent and CLI when there is no AGENTS.md' });
        break;
      }
    }
  }

  c.skip('the system prompt and built-in tool definitions');
  c.skip('personal and organization instructions set outside the repository');
  return c.result();
}
