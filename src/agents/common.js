// Shared pieces for the per-agent load models.

import { estimateTokens } from '../tokens.js';

/**
 * @typedef {object} Entry
 * @property {string} path     file path, root-relative (or ~/... for user files)
 * @property {'always'|'on-demand'} load
 * @property {'full'|'listing'} part  "listing" is the name and description line of a skill, command, subagent or rule
 * @property {number} tokens
 * @property {number} bytes
 * @property {number} lines
 * @property {string} reason   why this agent loads it, in plain words
 * @property {string|null} via the file that imports this one, if any
 * @property {string[]|null} scope  globs that trigger an on-demand entry
 */

/** Directories from the project root down to the start directory, as path prefixes. */
export function chainDirs(from) {
  const out = [''];
  if (!from) return out;
  let acc = '';
  for (const seg of from.split('/').filter(Boolean)) {
    acc += `${seg}/`;
    out.push(acc);
  }
  return out;
}

/** "a/b/c.md" -> "a/b/", "c.md" -> "". */
export function dirPrefix(p) {
  const i = p.lastIndexOf('/');
  return i === -1 ? '' : p.slice(0, i + 1);
}

export function baseName(p) {
  const i = p.lastIndexOf('/');
  return i === -1 ? p : p.slice(i + 1);
}

/** Is the path inside the start directory (or anywhere, when starting at the root)? */
export function underFrom(p, from) {
  return !from || p.startsWith(`${from}/`);
}

export function countLines(text) {
  if (!text) return 0;
  let n = 1;
  for (let i = 0; i < text.length; i++) if (text.charCodeAt(i) === 10) n++;
  if (text.endsWith('\n')) n--;
  return n;
}

const byteLength = (s) => Buffer.byteLength(s, 'utf8');

export class Collector {
  /**
   * @param {string} id
   * @param {string} label
   * @param {{ fs: import('../fs.js').ProjectFS, scale?: number }} ctx
   */
  constructor(id, label, ctx) {
    this.id = id;
    this.label = label;
    this.ctx = ctx;
    /** @type {Entry[]} */
    this.entries = [];
    this.notes = [];
    this.unmeasured = [];
    this.seen = new Set();
  }

  key(path, part) {
    const c = this.ctx.fs.canonical(path);
    return `${c == null ? path : c}|${part}`;
  }

  has(path, part = 'full') {
    return this.seen.has(this.key(path, part));
  }

  /**
   * Record one thing the agent loads. Returns false when the same file
   * (after symlinks) is already counted, so nothing is counted twice.
   */
  add({ path, load, part = 'full', text, reason, via = null, scope = null, rawLines = null }) {
    const k = this.key(path, part);
    if (this.seen.has(k)) return false;
    this.seen.add(k);
    const entry = {
      path,
      load,
      part,
      tokens: text ? estimateTokens(text, this.ctx.scale) : 0,
      bytes: byteLength(text || ''),
      lines: rawLines == null ? countLines(text) : rawLines,
      reason,
      via,
      scope: scope && scope.length ? scope : null,
    };
    // Kept for findings and section ranking, left out of JSON output.
    Object.defineProperty(entry, 'text', { value: text || '', enumerable: false });
    this.entries.push(entry);
    return true;
  }

  note(type, data) {
    this.notes.push({ type, ...data });
  }

  skip(what) {
    if (!this.unmeasured.includes(what)) this.unmeasured.push(what);
  }

  result() {
    let always = 0;
    let onDemand = 0;
    let files = 0;
    for (const e of this.entries) {
      if (e.load === 'always') {
        always += e.tokens;
        files++;
      } else onDemand += e.tokens;
    }
    return {
      id: this.id,
      label: this.label,
      always,
      onDemand,
      files,
      entries: this.entries,
      notes: this.notes,
      unmeasured: this.unmeasured,
    };
  }
}
