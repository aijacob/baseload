// A small frontmatter reader for the handful of keys agents use
// (description, paths, globs, alwaysApply, applyTo, name, when_to_use ...).
// It is not a YAML parser. It reads top-level `key: value` pairs, quoted
// strings, booleans, inline lists, block lists and folded/literal blocks,
// which covers every instruction file format baseload models.

const OPEN = /^\uFEFF?---[ \t]*\r?\n/;

/**
 * @param {string} text
 * @returns {{ data: Record<string, any>, body: string, hasFrontmatter: boolean }}
 */
export function parseFrontmatter(text) {
  const empty = { data: {}, body: text.replace(/^\uFEFF/, ''), hasFrontmatter: false };
  const open = OPEN.exec(text);
  if (!open) return empty;
  const rest = text.slice(open[0].length);
  const close = /^(?:---|\.\.\.)[ \t]*\r?$/m.exec(rest);
  if (!close) return empty;
  const raw = rest.slice(0, close.index);
  let body = rest.slice(close.index + close[0].length);
  body = body.replace(/^\r?\n/, '');
  return { data: parseBlock(raw), body, hasFrontmatter: true };
}

function parseBlock(raw) {
  const lines = raw.split(/\r?\n/);
  const data = {};
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const m = /^([A-Za-z0-9_.-]+)[ \t]*:(.*)$/.exec(line);
    if (!m) {
      i++;
      continue;
    }
    const key = m[1];
    let value = stripComment(m[2]).trim();
    i++;

    // Folded (>) or literal (|) block scalar.
    if (/^[>|][+-]?$/.test(value)) {
      const folded = value[0] === '>';
      const parts = [];
      while (i < lines.length && (/^[ \t]+\S/.test(lines[i]) || lines[i].trim() === '')) {
        parts.push(lines[i].trim());
        i++;
      }
      while (parts.length && parts[parts.length - 1] === '') parts.pop();
      data[key] = folded ? parts.join(' ').replace(/ {2,}/g, ' ') : parts.join('\n');
      continue;
    }

    if (value === '') {
      // Block list, or a plain scalar continued on indented lines.
      const items = [];
      const cont = [];
      while (i < lines.length && (/^[ \t]+\S/.test(lines[i]) || /^-[ \t]+\S/.test(lines[i]))) {
        const li = /^[ \t]*-[ \t]+(.*)$/.exec(lines[i]);
        if (li) items.push(scalar(stripComment(li[1]).trim()));
        else cont.push(lines[i].trim());
        i++;
      }
      if (items.length) data[key] = items;
      else if (cont.length) data[key] = cont.join(' ');
      else data[key] = null;
      continue;
    }

    if (value.startsWith('[')) {
      // Inline list, possibly spanning lines.
      let buf = value;
      while (!buf.includes(']') && i < lines.length) {
        buf += ' ' + lines[i].trim();
        i++;
      }
      data[key] = splitList(buf.replace(/^\[/, '').replace(/\].*$/, ''));
      continue;
    }

    // Plain or quoted scalar, possibly continued on indented lines.
    const quoted = value.startsWith('"') || value.startsWith("'");
    if (!quoted) {
      while (i < lines.length && /^[ \t]+\S/.test(lines[i]) && !/^[ \t]*-[ \t]/.test(lines[i])) {
        value += ' ' + lines[i].trim();
        i++;
      }
    }
    data[key] = scalar(value);
  }
  return data;
}

function stripComment(s) {
  // A `#` starts a comment only when it follows whitespace and sits outside quotes.
  let inS = false;
  let inD = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === "'" && !inD) inS = !inS;
    else if (ch === '"' && !inS) inD = !inD;
    else if (ch === '#' && !inS && !inD && (i === 0 || /\s/.test(s[i - 1]))) return s.slice(0, i);
  }
  return s;
}

function unquote(s) {
  if (s.length >= 2) {
    const a = s[0];
    const b = s[s.length - 1];
    if (a === '"' && b === '"') return s.slice(1, -1).replace(/\\"/g, '"').replace(/\\n/g, '\n').replace(/\\\\/g, '\\');
    if (a === "'" && b === "'") return s.slice(1, -1).replace(/''/g, "'");
  }
  return s;
}

function scalar(s) {
  if (s === 'true' || s === 'True' || s === 'TRUE') return true;
  if (s === 'false' || s === 'False' || s === 'FALSE') return false;
  if (s === 'null' || s === '~') return null;
  return unquote(s);
}

function splitList(s) {
  const out = [];
  let cur = '';
  let q = '';
  for (const ch of s) {
    if (q) {
      cur += ch;
      if (ch === q) q = '';
    } else if (ch === '"' || ch === "'") {
      q = ch;
      cur += ch;
    } else if (ch === ',') {
      if (cur.trim()) out.push(unquote(cur.trim()));
      cur = '';
    } else cur += ch;
  }
  if (cur.trim()) out.push(unquote(cur.trim()));
  return out;
}

/**
 * Normalise a "list of globs" value. Agents accept a YAML list, an inline
 * list, or one comma-separated string.
 * @returns {string[]}
 */
export function toList(value) {
  if (value == null || value === '') return [];
  if (Array.isArray(value)) return value.map((v) => String(v).trim()).filter(Boolean);
  if (typeof value === 'string') return splitOutsideBraces(value).map((v) => unquote(v.trim())).filter(Boolean);
  return [];
}

// "src/**/*.{ts,tsx}, docs/**" has two globs, not three.
function splitOutsideBraces(s) {
  const out = [];
  let depth = 0;
  let cur = '';
  for (const ch of s) {
    if (ch === '{') depth++;
    else if (ch === '}' && depth > 0) depth--;
    if (ch === ',' && depth === 0) {
      out.push(cur);
      cur = '';
    } else cur += ch;
  }
  out.push(cur);
  return out;
}
