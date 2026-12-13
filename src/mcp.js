// MCP server over stdio, zero dependencies.
//
// Speaks both protocol eras:
//   - modern (2026-07-28): every request carries its version in
//     _meta["io.modelcontextprotocol/protocolVersion"], no handshake,
//     server/discover answers who we are.
//   - legacy (2025-11-25 and earlier): an `initialize` handshake.
//
// Three read-only tools. Tool definitions cost context in every session
// that enables this server, so descriptions are kept short on purpose:
// a test keeps them under 420 tokens.

import path from 'node:path';
import { createInterface } from 'node:readline';
import { gitTry, locateProject } from './fs.js';
import { VERSION, analyze, compare, defaultBaseRef } from './run.js';
import { estimateTokens } from './tokens.js';

const MODERN = ['2026-07-28'];
const LEGACY = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
const META_VERSION = 'io.modelcontextprotocol/protocolVersion';
const SERVER_INFO = { name: 'baseload', title: 'baseload', version: VERSION };
const INSTRUCTIONS =
  'Measures the tokens coding agents load from this project before the first prompt. Call measure_context before trimming CLAUDE.md, AGENTS.md, rules or skills, and diff_context after editing them.';

const AGENTS = ['claude-code', 'codex', 'cursor', 'copilot'];
const READ_ONLY = { readOnlyHint: true, openWorldHint: false };

export const TOOLS = [
  {
    name: 'measure_context',
    title: 'Measure agent context',
    description: 'Tokens each coding agent loads from the project before the first prompt, with the files, heaviest sections, findings and budget.',
    inputSchema: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Project directory (default: current).' },
        agents: { type: 'array', items: { type: 'string', enum: AGENTS } },
        from: { type: 'string', description: 'Directory the agent starts in.' },
      },
      additionalProperties: false,
    },
    annotations: READ_ONLY,
  },
  {
    name: 'diff_context',
    title: 'Diff agent context',
    description: 'What your changes add to those tokens, compared with a git ref.',
    inputSchema: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Project directory (default: current).' },
        base: { type: 'string', description: 'Git ref (default: the default branch).' },
      },
      additionalProperties: false,
    },
    annotations: READ_ONLY,
  },
  {
    name: 'estimate_tokens',
    title: 'Estimate tokens',
    description: 'Estimate the tokens in a piece of text before adding it to an instruction file.',
    inputSchema: {
      type: 'object',
      properties: { text: { type: 'string' } },
      required: ['text'],
      additionalProperties: false,
    },
    annotations: READ_ONLY,
  },
];

class ToolError extends Error {}

function project(args, cwd) {
  const dir = path.resolve(cwd, typeof args.path === 'string' && args.path ? args.path : '.');
  const p = locateProject(dir);
  if (args.path) return { root: dir, from: '', isGit: p.isGit };
  return p;
}

function agentsArg(args) {
  if (args.agents === undefined) return null;
  if (!Array.isArray(args.agents) || args.agents.some((a) => typeof a !== 'string')) throw new ToolError('"agents" must be a list of agent ids');
  return args.agents.length ? args.agents : null;
}

function slimEntry(e) {
  const out = { path: e.path, tokens: e.tokens, reason: e.reason };
  if (e.part === 'listing') out.part = 'description';
  if (e.via) out.via = e.via;
  return out;
}

/** The report, trimmed to what an agent needs to act on. */
export function summarizeReport(r) {
  return {
    ok: r.ok,
    agents: r.agents.map((a) => {
      const b = r.budget.rows.find((x) => x.id === a.id);
      return {
        id: a.id,
        alwaysLoaded: a.always,
        onDemand: a.onDemand,
        budget: b && b.budget != null ? b.budget : null,
        overBy: b && b.over ? b.over : 0,
        files: a.entries.filter((e) => e.load === 'always').map(slimEntry),
        notCounted: a.unmeasured,
      };
    }),
    heaviestSections: r.sections.map((s) => ({ path: s.path, line: s.line, title: s.title, tokens: s.tokens })),
    findings: r.findings.map((f) => {
      const o = { level: f.level, id: f.id, path: f.path, message: f.message };
      if (f.line) o.line = f.line;
      if (f.tokens) o.tokens = f.tokens;
      if (f.hint) o.hint = f.hint;
      return o;
    }),
    configWarnings: r.warnings,
  };
}

export function summarizeDiff(d) {
  return {
    ok: d.ok,
    base: d.base,
    agents: d.agents.map((a) => ({ id: a.id, before: a.before, after: a.after, change: a.delta, files: a.changes })),
    maxIncrease: d.maxIncrease,
    tooBig: d.violations,
    newFindings: (d.newFindings || []).map((f) => ({ level: f.level, id: f.id, path: f.path, line: f.line || null, message: f.message })),
  };
}

/**
 * Run one tool. Throws ToolError for problems the caller can fix.
 * @param {string} name
 * @param {object} args
 * @param {{ cwd: string }} ctx
 */
export function callTool(name, args, ctx) {
  if (!args || typeof args !== 'object' || Array.isArray(args)) args = {};
  try {
    if (name === 'measure_context') {
      const p = project(args, ctx.cwd);
      const from = typeof args.from === 'string' ? args.from : p.from;
      return summarizeReport(analyze({ root: p.root, from, agents: agentsArg(args) }));
    }
    if (name === 'diff_context') {
      const p = project(args, ctx.cwd);
      if (!p.isGit) throw new ToolError('diff_context needs a git repository');
      let base = typeof args.base === 'string' && args.base ? args.base : defaultBaseRef(p.root);
      if (!base && gitTry(p.root, ['rev-parse', '--verify', '--quiet', 'HEAD^{commit}'])) base = 'HEAD';
      if (!base) throw new ToolError('no base ref found; pass "base"');
      return summarizeDiff(compare({ root: p.root, from: p.from, base }));
    }
    if (name === 'estimate_tokens') {
      if (typeof args.text !== 'string') throw new ToolError('"text" must be a string');
      return { tokens: estimateTokens(args.text), characters: args.text.length };
    }
  } catch (e) {
    if (e instanceof ToolError) throw e;
    if (e && (e.code === 'USAGE' || e.code === 'CONFIG' || e.code === 'BAD_REF')) throw new ToolError(e.message);
    throw e;
  }
  const err = new Error(`unknown tool "${name}"`);
  err.rpc = -32602;
  throw err;
}

/**
 * Handle one parsed JSON-RPC message. Returns the response object, or null
 * for notifications.
 * @param {any} msg
 * @param {{ cwd: string, state: { legacy: string|null } }} ctx
 */
export function handle(msg, ctx) {
  if (!msg || typeof msg !== 'object' || Array.isArray(msg) || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') {
    return { jsonrpc: '2.0', id: msg && msg.id !== undefined ? msg.id : null, error: { code: -32600, message: 'Invalid Request' } };
  }
  const isNotification = msg.id === undefined;
  if (isNotification) return null;
  const id = msg.id;
  const params = msg.params && typeof msg.params === 'object' ? msg.params : {};
  const meta = params._meta && typeof params._meta === 'object' ? params._meta : {};
  const requested = meta[META_VERSION];
  const modern = typeof requested === 'string';
  const ok = (result) => ({ jsonrpc: '2.0', id, result: modern ? { resultType: 'complete', ...result } : result });
  const fail = (code, message, data) => ({ jsonrpc: '2.0', id, error: data ? { code, message, data } : { code, message } });

  if (modern && !MODERN.includes(requested)) {
    return fail(-32022, 'Unsupported protocol version', { supported: [...MODERN, ...LEGACY], requested });
  }

  switch (msg.method) {
    case 'initialize': {
      const asked = typeof params.protocolVersion === 'string' ? params.protocolVersion : LEGACY[0];
      const version = LEGACY.includes(asked) ? asked : LEGACY[0];
      ctx.state.legacy = version;
      return ok({ protocolVersion: version, capabilities: { tools: { listChanged: false } }, serverInfo: SERVER_INFO, instructions: INSTRUCTIONS });
    }
    case 'server/discover':
      return ok({
        supportedVersions: [...MODERN, ...LEGACY],
        capabilities: { tools: {} },
        _meta: { 'io.modelcontextprotocol/serverInfo': SERVER_INFO },
        instructions: INSTRUCTIONS,
      });
    case 'ping':
      return ok({});
    case 'tools/list':
      return ok({ tools: TOOLS });
    case 'tools/call': {
      const name = params.name;
      if (typeof name !== 'string' || !TOOLS.some((t) => t.name === name)) return fail(-32602, `Unknown tool: ${name}`);
      try {
        const data = callTool(name, params.arguments, ctx);
        return ok({ content: [{ type: 'text', text: JSON.stringify(data, null, 2) }], structuredContent: data, isError: false });
      } catch (e) {
        const message = e instanceof ToolError ? e.message : `baseload failed: ${e && e.message ? e.message : e}`;
        return ok({ content: [{ type: 'text', text: message }], isError: true });
      }
    }
    default:
      return fail(-32601, `Method not found: ${msg.method}`);
  }
}

/**
 * Serve MCP on stdin and stdout until stdin closes.
 * @param {{ input?: NodeJS.ReadableStream, output?: NodeJS.WritableStream, cwd?: string }} [io]
 */
export function serve(io = {}) {
  const input = io.input || process.stdin;
  const output = io.output || process.stdout;
  const ctx = { cwd: io.cwd || process.cwd(), state: { legacy: null } };
  const send = (obj) => output.write(`${JSON.stringify(obj)}\n`);
  const rl = createInterface({ input, crlfDelay: Infinity });
  rl.on('line', (line) => {
    if (!line.trim()) return;
    let msg;
    try {
      msg = JSON.parse(line);
    } catch {
      send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } });
      return;
    }
    let res;
    try {
      res = handle(msg, ctx);
    } catch (e) {
      res = { jsonrpc: '2.0', id: msg && msg.id !== undefined ? msg.id : null, error: { code: e.rpc || -32603, message: e.message || 'Internal error' } };
    }
    if (res) send(res);
  });
  return new Promise((resolve) => rl.on('close', resolve));
}
