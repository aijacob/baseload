// Turn a scan into findings. Every finding that can be priced carries the
// number of always-loaded tokens it accounts for, so the list reads as
// "what to cut first" and not as a style review.

import { CODEX_LIMIT } from './agents/codex.js';
import { baseName } from './agents/common.js';
import { splitBlocks, splitSections } from './markdown.js';
import { estimateTokens, fmt } from './tokens.js';

/**
 * @typedef {object} Finding
 * @property {'error'|'warn'|'info'} level
 * @property {string} id
 * @property {string[]} agents
 * @property {string} path
 * @property {number} [line]
 * @property {string} message
 * @property {number} [tokens]
 * @property {string} [hint]
 */

const CLAUDE_MD_LINES = 200;
const CURSOR_RULE_LINES = 500;
const DUP_MIN_TOKENS = 20;
const DUP_MIN_CHARS = 80;
const ORDER = { error: 0, warn: 1, info: 2 };

/**
 * @param {{ agents: any[] }} result  output of scan()
 * @param {{ tokenScale?: number }} [config]
 * @returns {Finding[]}
 */
export function collectFindings(result, config = {}) {
  const scale = config.tokenScale || 1;
  /** @type {Map<string, Finding>} */
  const merged = new Map();
  const push = (agent, f) => {
    const key = `${f.id}|${f.path}|${f.line || 0}|${f.message}`;
    const prev = merged.get(key);
    if (prev) {
      if (!prev.agents.includes(agent.id)) prev.agents.push(agent.id);
    } else merged.set(key, { ...f, agents: [agent.id] });
  };

  for (const agent of result.agents) {
    for (const n of agent.notes) {
      const f = fromNote(n, scale);
      if (f) push(agent, f);
    }

    for (const e of agent.entries) {
      if (e.load !== 'always' || e.part !== 'full') continue;
      const name = baseName(e.path);
      if (agent.id === 'claude-code' && (name === 'CLAUDE.md' || name === 'CLAUDE.local.md') && e.lines > CLAUDE_MD_LINES) {
        push(agent, {
          level: 'warn',
          id: 'long-file',
          path: e.path,
          tokens: e.tokens,
          message: `${e.path} is ${fmt(e.lines)} lines. Claude Code's docs say to target under ${CLAUDE_MD_LINES} lines per CLAUDE.md, because longer files are followed less reliably.`,
          hint: 'Move procedures into skills and area-specific notes into .claude/rules files with a `paths` field.',
        });
      }
      if (agent.id === 'cursor' && e.path.includes('.cursor/rules/') && e.lines > CURSOR_RULE_LINES) {
        push(agent, {
          level: 'warn',
          id: 'long-file',
          path: e.path,
          tokens: e.tokens,
          message: `${e.path} is ${fmt(e.lines)} lines and always applied. Cursor's docs say to keep rules under ${CURSOR_RULE_LINES} lines.`,
          hint: 'Split it, and give the parts `globs` so they load only with matching files.',
        });
      }
    }

    for (const f of duplicates(agent, scale)) push(agent, f);
  }

  return [...merged.values()].sort(
    (a, b) => ORDER[a.level] - ORDER[b.level] || (b.tokens || 0) - (a.tokens || 0) || a.path.localeCompare(b.path),
  );
}

function fromNote(n, scale) {
  switch (n.type) {
    case 'broken-import':
      return {
        level: 'error',
        id: 'broken-import',
        path: n.path,
        line: n.line,
        message: `@${n.raw} does not point to a file, so nothing is imported.`,
        hint: 'Fix the path, or wrap it in backticks if it is not meant to be an import.',
      };
    case 'import-depth':
      return {
        level: 'error',
        id: 'import-depth',
        path: n.path,
        line: n.line,
        message: `${n.target} is more than ${n.limit} imports deep, so Claude Code does not load it.`,
        hint: 'Import it from a file closer to CLAUDE.md.',
      };
    case 'external-import':
      return {
        level: 'info',
        id: 'external-import',
        path: n.path,
        line: n.line,
        message: `@${n.raw} points outside the project and is not counted.`,
        hint: 'Claude Code asks each person to approve external imports before loading them.',
      };
    case 'codex-limit':
      return {
        level: 'error',
        id: 'codex-limit',
        path: n.path,
        message: `Codex instructions add up to ${(n.bytes / 1024).toFixed(1)} KiB, over the default ${n.limit / 1024} KiB limit (project_doc_max_bytes). Codex stops adding files at the limit, so guidance from ${n.path} onward can be cut off.`,
        hint: 'Trim the files, or raise project_doc_max_bytes in ~/.codex/config.toml on every machine.',
      };
    case 'codex-shadowed': {
      const tokens = estimateTokens(n.text, scale);
      return {
        level: 'info',
        id: 'shadowed-file',
        path: n.path,
        tokens,
        message: `Codex ignores ${n.path} because ${n.by} sits in the same directory.`,
        hint: 'Remove the override when it is no longer needed.',
      };
    }
    case 'agents-md-unread': {
      const tokens = estimateTokens(n.text, scale);
      return {
        level: 'info',
        id: 'unread-file',
        path: n.path,
        tokens,
        message: `Claude Code does not read ${n.path} here, because a CLAUDE.md exists at or above this directory. About ${fmt(tokens)} tokens of instructions never reach it.`,
        hint: `If Claude should follow it, add @${baseName(n.path)} to CLAUDE.md. If CLAUDE.md repeats it on purpose, ignore this.`,
      };
    }
    case 'listing-truncated':
      return {
        level: 'warn',
        id: 'listing-truncated',
        path: n.path,
        message: `The ${n.kind} description is ${fmt(n.chars)} characters. Claude Code cuts the listing at ${fmt(n.limit)}, so the end is never seen.`,
        hint: 'Put the trigger words first and shorten the rest.',
      };
    default:
      return null;
  }
}

function duplicates(agent, scale) {
  /** @type {Map<string, { path: string, line: number, tokens: number }[]>} */
  const seen = new Map();
  for (const e of agent.entries) {
    if (e.load !== 'always' || e.part !== 'full' || !e.text) continue;
    for (const b of splitBlocks(e.text)) {
      if (b.key.length < DUP_MIN_CHARS) continue;
      const tokens = estimateTokens(b.text, scale);
      if (tokens < DUP_MIN_TOKENS) continue;
      const list = seen.get(b.key) || [];
      list.push({ path: e.path, line: b.line, tokens });
      seen.set(b.key, list);
    }
  }
  /** @type {Map<string, { files: string[], blocks: number, tokens: number, line: number }>} */
  const groups = new Map();
  for (const list of seen.values()) {
    if (list.length < 2) continue;
    const files = [...new Set(list.map((o) => o.path))].sort();
    const key = files.join('\n');
    const g = groups.get(key) || { files, blocks: 0, tokens: 0, line: list[list.length - 1].line };
    g.blocks += 1;
    g.tokens += list[0].tokens * (list.length - 1);
    groups.set(key, g);
  }
  const out = [];
  for (const g of groups.values()) {
    const what = `${g.blocks} block${g.blocks === 1 ? '' : 's'}`;
    const where = g.files.length === 1 ? `appear${g.blocks === 1 ? 's' : ''} more than once in ${g.files[0]}` : `${g.blocks === 1 ? 'is' : 'are'} repeated across ${g.files.join(' and ')}`;
    out.push({
      level: 'warn',
      id: 'duplicate',
      path: g.files[g.files.length - 1],
      line: g.line,
      tokens: g.tokens,
      message: `${what} ${where}. About ${fmt(g.tokens)} tokens are loaded twice.`,
      hint: 'Keep one copy. If two tools need it, have one file import or point to the other.',
    });
  }
  return out;
}

/**
 * The heaviest sections among always-loaded files, across agents.
 * @param {{ agents: any[] }} result
 * @param {{ top?: number, tokenScale?: number }} [opts]
 * @returns {{ path: string, title: string, line: number, tokens: number, agents: string[] }[]}
 */
export function heaviestSections(result, opts = {}) {
  const top = opts.top == null ? 8 : opts.top;
  const scale = opts.tokenScale || 1;
  const byKey = new Map();
  for (const agent of result.agents) {
    for (const e of agent.entries) {
      if (e.load !== 'always' || e.part !== 'full' || !e.text) continue;
      for (const s of splitSections(e.text)) {
        const key = `${e.path}|${s.line}`;
        const prev = byKey.get(key);
        if (prev) {
          if (!prev.agents.includes(agent.id)) prev.agents.push(agent.id);
          continue;
        }
        byKey.set(key, { path: e.path, title: s.title, line: s.line, tokens: estimateTokens(s.text, scale), agents: [agent.id] });
      }
    }
  }
  return [...byKey.values()]
    .filter((s) => s.tokens >= 40)
    .sort((a, b) => b.tokens - a.tokens)
    .slice(0, top);
}

export { CODEX_LIMIT };
