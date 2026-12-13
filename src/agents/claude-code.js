// Claude Code load model.
//
// Source: https://code.claude.com/docs/en/memory, /skills and /sub-agents
// (read 2026-12). The rules this file encodes:
//
//   At launch
//   - CLAUDE.md, .claude/CLAUDE.md and CLAUDE.local.md in the start directory
//     and every directory above it.
//   - AGENTS.md and .claude/AGENTS.md in those directories, only when none of
//     the three CLAUDE.md files exist there or above.
//   - Every @path import in those files, up to four hops deep. Imports inside
//     code spans and fenced blocks are not imports.
//   - .claude/rules/**/*.md without `paths` frontmatter.
//   - One listing line (name and description) per skill, command and subagent.
//     Skill and command listings are cut at 1,536 characters. Skills with
//     `disable-model-invocation: true` are not listed.
//   - Block-level HTML comments are stripped before injection.
//
//   On demand
//   - CLAUDE.md files in subdirectories, once Claude touches a file there.
//   - Rules with `paths`, when a matching file is in play.
//   - Skill bodies when invoked, subagent prompts inside the subagent.

import { posix } from 'node:path';
import { parseFrontmatter, toList } from '../frontmatter.js';
import { findImports, looksLikeFileImport, stripBlockComments } from '../markdown.js';
import { Collector, baseName, chainDirs, countLines, dirPrefix, underFrom } from './common.js';

export const id = 'claude-code';
export const label = 'Claude Code';

const MEMORY = ['CLAUDE.md', '.claude/CLAUDE.md', 'CLAUDE.local.md'];
const AGENTS = ['AGENTS.md', '.claude/AGENTS.md'];
const MAX_HOPS = 4;
const LISTING_LIMIT = 1536;
const USER = '~/.claude/';

export function detect(files) {
  return files.some(
    (f) =>
      !f.startsWith('~/') &&
      (/(^|\/)CLAUDE(\.local)?\.md$/.test(f) || /(^|\/)\.claude\/(rules|skills|agents|commands)\//.test(f)),
  );
}

export function scan(ctx) {
  const c = new Collector(id, label, ctx);
  const { fs, from } = ctx;
  const files = fs.list();
  const chain = chainDirs(from);
  const chainSet = new Set(chain);
  const user = ctx.user && files.some((f) => f.startsWith(USER));

  // ---- instructions loaded at launch ------------------------------------
  if (user && fs.isFile(`${USER}CLAUDE.md`)) {
    loadMemory(c, `${USER}CLAUDE.md`, { load: 'always', reason: 'user instructions, every project' });
  }

  const present = [];
  for (const d of chain) for (const n of MEMORY) if (fs.isFile(d + n)) present.push({ path: d + n, dir: d });
  const hasClaudeMd = present.length > 0;
  const startDir = chain[chain.length - 1];

  for (const { path, dir } of present) {
    const kind = path.endsWith('CLAUDE.local.md') ? 'local' : 'project';
    loadMemory(c, path, {
      load: 'always',
      reason: `${kind} instructions${dir !== startDir ? ', above the start directory' : ''}`,
    });
  }

  if (!hasClaudeMd) {
    for (const d of chain)
      for (const n of AGENTS)
        if (fs.isFile(d + n))
          loadMemory(c, d + n, { load: 'always', reason: 'read as project instructions, no CLAUDE.md here or above' });
  }

  // ---- rules --------------------------------------------------------------
  const ruleRoots = chain.map((d) => `${d}.claude/rules/`);
  if (user) ruleRoots.unshift(`${USER}rules/`);
  for (const f of files) {
    if (!f.endsWith('.md')) continue;
    const root = ruleRoots.find((r) => f.startsWith(r));
    if (root) {
      rule(c, f, true);
      continue;
    }
    const nested = /^(.+\/)\.claude\/rules\/.+\.md$/.exec(f);
    if (nested && !chainSet.has(nested[1]) && underFrom(f, from)) rule(c, f, false, nested[1]);
  }

  // ---- skills, commands, subagents ---------------------------------------
  const configRoots = chain.map((d) => `${d}.claude/`);
  if (user) configRoots.unshift(USER);
  for (const f of files) {
    const launch = configRoots.find((r) => f.startsWith(r));
    let rest;
    if (launch) rest = f.slice(launch.length);
    else {
      const nested = /^(.+\/)\.claude\/(.+)$/.exec(f);
      if (!nested || !underFrom(f, from)) continue;
      rest = nested[2];
    }
    let m;
    if ((m = /^skills\/([^/]+)\/SKILL\.md$/.exec(rest))) listed(c, f, { kind: 'skill', name: m[1], launch: !!launch });
    else if ((m = /^commands\/(.+)\.md$/.exec(rest)))
      listed(c, f, { kind: 'command', name: m[1].split('/').join(':'), launch: !!launch });
    else if ((m = /^agents\/(.+)\.md$/.exec(rest))) listed(c, f, { kind: 'subagent', name: baseName(m[1]), launch: !!launch });
  }

  // ---- instructions that load as Claude moves around ---------------------
  for (const f of files) {
    if (f.startsWith('~/') || !underFrom(f, from)) continue;
    const name = baseName(f);
    const dir = dirPrefix(f);
    if (name === 'CLAUDE.md' || name === 'CLAUDE.local.md') {
      const owner = dir.endsWith('.claude/') ? dir.slice(0, -'.claude/'.length) : dir;
      if (chainSet.has(owner)) continue;
      loadMemory(c, f, { load: 'on-demand', reason: `loads when Claude touches a file in ${owner}` });
    } else if (name === 'AGENTS.md' && !hasClaudeMd) {
      const owner = dir.endsWith('.claude/') ? dir.slice(0, -'.claude/'.length) : dir;
      if (chainSet.has(owner)) continue;
      if (MEMORY.some((n) => fs.isFile(owner + n))) continue;
      loadMemory(c, f, { load: 'on-demand', reason: `loads when Claude reads a file in ${owner}` });
    }
  }

  // ---- things the author may not expect ------------------------------------
  if (hasClaudeMd) {
    for (const d of chain)
      for (const n of AGENTS) {
        const p = d + n;
        if (fs.isFile(p) && !c.has(p)) {
          const text = fs.read(p) || '';
          if (text.trim()) c.note('agents-md-unread', { path: p, text });
        }
      }
  }

  const mcp = fs.read('.mcp.json');
  if (mcp) {
    try {
      const n = Object.keys(JSON.parse(mcp).mcpServers || {}).length;
      if (n) c.skip(`tool definitions from ${n} MCP server${n === 1 ? '' : 's'} in .mcp.json`);
    } catch {
      /* not valid JSON, nothing to say */
    }
  }
  c.skip('the system prompt and built-in tool definitions');
  c.skip('auto memory (MEMORY.md, kept outside the repository)');
  c.skip('skills and subagents from installed plugins');
  if (!ctx.user) c.skip('user and managed files in ~/.claude (add --user to include yours)');

  return c.result();
}

function rule(c, path, launch, nestedDir = null) {
  const raw = c.ctx.fs.read(path);
  if (raw == null) return;
  const { data } = parseFrontmatter(raw);
  const paths = toList(data.paths);
  if (paths.length) {
    loadMemory(c, path, { load: 'on-demand', reason: 'path-scoped rule, loads with matching files', scope: paths, frontmatter: true });
  } else if (launch) {
    loadMemory(c, path, {
      load: 'always',
      reason: path.startsWith(USER) ? 'user rule without paths, every project' : 'rule without paths, loads at launch',
      frontmatter: true,
    });
  } else {
    loadMemory(c, path, { load: 'on-demand', reason: `nested rule, loads when Claude works in ${nestedDir}`, frontmatter: true });
  }
}

function listed(c, path, { kind, name, launch }) {
  const raw = c.ctx.fs.read(path);
  if (raw == null) return;
  const { data, body, hasFrontmatter } = parseFrontmatter(raw);
  // A subagent needs frontmatter. A stray README in .claude/agents is not one.
  if (kind === 'subagent' && !(hasFrontmatter && (data.description || data.name))) return;
  const shown = typeof data.name === 'string' && data.name.trim() && kind !== 'command' ? data.name.trim() : name;
  let desc = [data.description, kind === 'subagent' ? null : data.when_to_use]
    .filter((v) => typeof v === 'string' && v.trim())
    .join(' ')
    .trim();
  if (!desc) {
    const first = body.split('\n').find((l) => l.trim());
    desc = first ? first.replace(/^#+\s*/, '').trim() : '';
  }
  if (kind !== 'subagent' && desc.length > LISTING_LIMIT) {
    c.note('listing-truncated', { path, kind, chars: desc.length, limit: LISTING_LIMIT });
    desc = desc.slice(0, LISTING_LIMIT);
  }
  const hidden = kind !== 'subagent' && data['disable-model-invocation'] === true;
  const lines = countLines(raw);
  if (!hidden) {
    c.add({
      path,
      part: 'listing',
      load: launch ? 'always' : 'on-demand',
      text: `${shown}: ${desc}`,
      reason:
        kind === 'subagent'
          ? 'subagent description, used to decide when to delegate'
          : `${kind} description, listed so Claude can invoke it`,
      rawLines: 1,
    });
  }
  c.add({
    path,
    part: 'full',
    load: 'on-demand',
    text: body,
    reason:
      kind === 'subagent'
        ? 'subagent prompt, loads only inside the subagent'
        : hidden
          ? `${kind} with disable-model-invocation, loads only when you run it`
          : `${kind} body, loads when invoked`,
    rawLines: lines,
  });
}

function loadMemory(c, path, opts, hops = 0) {
  const fs = c.ctx.fs;
  if (c.has(path)) return;
  const raw = fs.read(path);
  if (raw == null) return;
  const isMarkdown = /\.(md|mdc|mdx|markdown)$/i.test(path);
  let text = opts.frontmatter ? parseFrontmatter(raw).body : raw;
  if (isMarkdown) text = stripBlockComments(text);
  const added = c.add({
    path,
    load: opts.load,
    text,
    reason: opts.reason,
    via: opts.via || null,
    scope: opts.scope || null,
    rawLines: countLines(raw),
  });
  if (!added || !isMarkdown) return;

  for (const imp of findImports(text)) {
    const target = resolveImport(c, path, imp.raw);
    if (target.external) {
      c.note('external-import', { path, raw: imp.raw, line: imp.line });
      continue;
    }
    if (!target.path) {
      if (looksLikeFileImport(imp.raw)) c.note('broken-import', { path, raw: imp.raw, line: imp.line });
      continue;
    }
    if (c.has(target.path)) continue;
    if (hops + 1 > MAX_HOPS) {
      c.note('import-depth', { path, target: target.path, line: imp.line, limit: MAX_HOPS });
      continue;
    }
    loadMemory(c, target.path, { load: opts.load, reason: `imported by ${path}`, via: path, scope: opts.scope }, hops + 1);
  }
}

function resolveImport(c, fromPath, raw) {
  const fs = c.ctx.fs;
  const candidates = [raw, raw.replace(/[.,;:!?)\]]+$/, ''), raw.replace(/#.*$/, '')];
  for (const cand of candidates) {
    if (!cand) continue;
    if (cand.startsWith('~/')) {
      if (fs.isFile(cand)) return { path: cand };
      continue;
    }
    if (cand.startsWith('/')) continue;
    const base = dirPrefix(fromPath);
    const rel = posix.normalize(base + cand);
    if (rel.startsWith('..')) continue;
    if (fs.isFile(rel)) return { path: rel };
  }
  // Nothing resolved. Say "external" only for paths that clearly leave the project.
  if (/^(~\/|\/)/.test(raw)) return { external: true };
  if (!fromPath.startsWith('~/') && posix.normalize(dirPrefix(fromPath) + raw).startsWith('..') && looksLikeFileImport(raw))
    return { external: true };
  return {};
}
