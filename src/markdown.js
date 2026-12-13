// Markdown helpers that respect fenced code blocks: comment stripping,
// @import discovery, section and block splitting.

const FENCE = /^ {0,3}(`{3,}|~{3,})/;

/**
 * Walk lines and report which ones sit inside a fenced code block.
 * The fence delimiter lines themselves count as inside.
 * @param {string} text
 * @returns {{ text: string, inFence: boolean }[]}
 */
export function scanLines(text) {
  const lines = text.split('\n');
  const out = [];
  let fence = null; // { ch, len }
  for (const raw of lines) {
    const line = raw.endsWith('\r') ? raw.slice(0, -1) : raw;
    const m = FENCE.exec(line);
    if (fence) {
      out.push({ text: line, inFence: true });
      if (m && m[1][0] === fence.ch && m[1].length >= fence.len && line.trim() === m[1]) fence = null;
    } else if (m) {
      fence = { ch: m[1][0], len: m[1].length };
      out.push({ text: line, inFence: true });
    } else {
      out.push({ text: line, inFence: false });
    }
  }
  return out;
}

/**
 * Remove block-level HTML comments outside fenced code blocks. Claude Code
 * strips these from CLAUDE.md before the text reaches the model, so they
 * cost nothing there.
 * @param {string} text
 */
export function stripBlockComments(text) {
  const lines = scanLines(text);
  const out = [];
  let inComment = false;
  for (const { text: line, inFence } of lines) {
    if (inFence) {
      out.push(line);
      continue;
    }
    if (inComment) {
      const end = line.indexOf('-->');
      if (end === -1) continue;
      inComment = false;
      const tail = line.slice(end + 3);
      if (tail.trim()) out.push(tail);
      continue;
    }
    const start = /^ {0,3}<!--/.exec(line);
    if (!start) {
      out.push(line);
      continue;
    }
    const end = line.indexOf('-->', start[0].length);
    if (end === -1) {
      inComment = true;
      continue;
    }
    const tail = line.slice(end + 3);
    if (tail.trim()) out.push(tail);
  }
  return out.join('\n');
}

const SPAN = /(`+)[^`]*?\1/g;
const IMPORT = /(?:^|\s)@((?:\\ |[^\s\\])+)/g;

/**
 * Find `@path` imports the way Claude Code does: outside fenced blocks and
 * outside inline code spans. Returns the raw paths with `\ ` unescaped.
 * @param {string} text
 * @returns {{ raw: string, line: number }[]}
 */
export function findImports(text) {
  const found = [];
  const lines = scanLines(text);
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].inFence) continue;
    const line = lines[i].text.replace(SPAN, (m) => ' '.repeat(m.length));
    if (!line.includes('@')) continue;
    IMPORT.lastIndex = 0;
    let m;
    while ((m = IMPORT.exec(line))) {
      const raw = m[1].replace(/\\ /g, ' ');
      if (raw) found.push({ raw, line: i + 1 });
    }
  }
  return found;
}

const DOC_EXT = /\.(md|mdc|mdx|txt|json|jsonc|ya?ml|toml|rst|adoc)$/i;

/**
 * Does an unresolved `@thing` look like a file the author meant to import?
 * `@README.md` and `@./docs/setup` do. `@scope/package`, `@username`
 * and `@latest` do not.
 */
export function looksLikeFileImport(raw) {
  // Template placeholders and globs (@<DIR>/file.md, @{name}.md, @docs/*.md) are not imports.
  if (/[<>{}$*|]/.test(raw)) return false;
  if (/^(\.\.?\/|~\/|\/)/.test(raw)) return true;
  const cleaned = raw.replace(/[.,;:!?)\]]+$/, '');
  return DOC_EXT.test(cleaned);
}

/**
 * Split a document at ATX headings (outside fences).
 * @param {string} text
 * @returns {{ title: string, level: number, line: number, text: string }[]}
 */
export function splitSections(text) {
  const lines = scanLines(text);
  const sections = [];
  let cur = { title: '(top of file)', level: 0, line: 1, buf: [] };
  for (let i = 0; i < lines.length; i++) {
    const { text: line, inFence } = lines[i];
    const h = !inFence && /^ {0,3}(#{1,6})[ \t]+(.+?)[ \t]*#*[ \t]*$/.exec(line);
    if (h) {
      if (cur.buf.some((l) => l.trim())) sections.push(done(cur));
      cur = { title: h[2].trim(), level: h[1].length, line: i + 1, buf: [line] };
    } else cur.buf.push(line);
  }
  if (cur.buf.some((l) => l.trim())) sections.push(done(cur));
  return sections;
}

function done(s) {
  return { title: s.title, level: s.level, line: s.line, text: s.buf.join('\n') };
}

/**
 * Split a document into blocks: paragraphs, list runs and whole fenced
 * code blocks, separated by blank lines. Used for duplicate detection.
 * @param {string} text
 * @returns {{ line: number, text: string, key: string }[]}
 */
export function splitBlocks(text) {
  const lines = scanLines(text);
  const blocks = [];
  let buf = [];
  let start = 0;
  let wasFence = false;
  const flush = () => {
    if (buf.length) {
      const t = buf.join('\n');
      blocks.push({ line: start + 1, text: t, key: normalise(t) });
    }
    buf = [];
  };
  for (let i = 0; i < lines.length; i++) {
    const { text: line, inFence } = lines[i];
    if (inFence !== wasFence) {
      // Entering or leaving a fence always starts a new block.
      if (inFence) {
        flush();
        start = i;
      }
      wasFence = inFence;
    }
    if (!inFence && line.trim() === '') {
      flush();
      continue;
    }
    if (!buf.length) start = i;
    buf.push(line);
    if (inFence && i + 1 < lines.length && !lines[i + 1].inFence) flush();
  }
  flush();
  return blocks;
}

function normalise(t) {
  return t
    .toLowerCase()
    .replace(/^[ \t]*(?:[-*+]|\d+[.)])[ \t]+/gm, '')
    .replace(/^[ \t]*#{1,6}[ \t]+/gm, '')
    .replace(/[*_`]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}
