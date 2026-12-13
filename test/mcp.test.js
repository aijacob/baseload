import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { test } from 'node:test';
import { TOOLS, handle } from '../src/mcp.js';
import { estimateTokens } from '../src/tokens.js';
import { BIN, FIXTURE, repo, tmpDir, write } from './helpers.js';

const P = 'Always use TypeScript strict mode and never use default exports, because named exports keep refactors safe across the monorepo.';
const MODERN = { 'io.modelcontextprotocol/protocolVersion': '2026-07-28', 'io.modelcontextprotocol/clientInfo': { name: 't', version: '1' }, 'io.modelcontextprotocol/clientCapabilities': {} };
const ctx = (cwd = FIXTURE) => ({ cwd, state: { legacy: null } });
const call = (name, args, c = ctx('/')) => handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }, c).result;

test('legacy handshake negotiates a known version and falls back to the newest', () => {
  const c = ctx();
  const r = handle({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'x', version: '1' } } }, c).result;
  assert.equal(r.protocolVersion, '2025-06-18');
  assert.equal(r.serverInfo.name, 'baseload');
  assert.deepEqual(r.capabilities, { tools: { listChanged: false } });
  assert.equal(handle({ jsonrpc: '2.0', id: 2, method: 'initialize', params: { protocolVersion: '1999-01-01' } }, ctx()).result.protocolVersion, '2025-11-25');
  assert.equal(handle({ jsonrpc: '2.0', method: 'notifications/initialized' }, c), null);
});

test('modern requests: discover, per-request versions, unsupported version error', () => {
  const d = handle({ jsonrpc: '2.0', id: 'd', method: 'server/discover', params: { _meta: MODERN } }, ctx()).result;
  assert.equal(d.resultType, 'complete');
  assert.ok(d.supportedVersions.includes('2026-07-28') && d.supportedVersions.includes('2025-11-25'));
  assert.equal(d._meta['io.modelcontextprotocol/serverInfo'].name, 'baseload');
  const list = handle({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: { _meta: MODERN } }, ctx()).result;
  assert.equal(list.resultType, 'complete');
  assert.equal(list.tools.length, 3);
  const bad = handle({ jsonrpc: '2.0', id: 3, method: 'tools/list', params: { _meta: { 'io.modelcontextprotocol/protocolVersion': '1900-01-01' } } }, ctx());
  assert.equal(bad.error.code, -32022);
  assert.equal(bad.error.data.requested, '1900-01-01');
});

test('protocol errors', () => {
  assert.equal(handle({ jsonrpc: '2.0', id: 1, method: 'nope' }, ctx()).error.code, -32601);
  assert.equal(handle({ id: 1, method: 'ping' }, ctx()).error.code, -32600);
  assert.deepEqual(handle({ jsonrpc: '2.0', id: 1, method: 'ping' }, ctx()).result, {});
  assert.equal(handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'rm_rf' } }, ctx()).error.code, -32602);
});

test('tools are read-only and their definitions stay small', () => {
  for (const t of TOOLS) {
    assert.equal(t.annotations.readOnlyHint, true);
    assert.equal(t.inputSchema.type, 'object');
  }
  const cost = estimateTokens(JSON.stringify(TOOLS));
  assert.ok(cost < 420, `tool definitions cost ${cost} tokens`);
});

test('measure_context returns the report without file contents', () => {
  const r = call('measure_context', { path: FIXTURE });
  assert.equal(r.isError, false);
  const data = r.structuredContent;
  assert.deepEqual(data.agents.map((a) => a.id), ['claude-code', 'codex', 'cursor', 'copilot']);
  assert.equal(data.agents[0].alwaysLoaded, data.agents[0].files.reduce((s, f) => s + f.tokens, 0));
  assert.ok(data.findings.some((f) => f.id === 'broken-import' && f.line === 7));
  assert.equal(JSON.parse(r.content[0].text).agents.length, 4);
  assert.ok(!r.content[0].text.includes('Monorepo for the Acme storefront'));
  const one = call('measure_context', { path: FIXTURE, agents: ['codex'] }).structuredContent;
  assert.deepEqual(one.agents.map((a) => a.id), ['codex']);
  const viaPath = call('measure_context', { path: FIXTURE }, ctx('/')).structuredContent;
  assert.equal(viaPath.agents[0].alwaysLoaded, data.agents[0].alwaysLoaded);
});

test('tool problems come back as isError, not protocol errors', () => {
  const bad = call('measure_context', { path: FIXTURE, agents: ['gemini'] });
  assert.equal(bad.isError, true);
  assert.match(bad.content[0].text, /unknown agent "gemini"/);
  assert.equal(call('estimate_tokens', {}).isError, true);
  const plain = tmpDir();
  write(plain, { 'CLAUDE.md': P });
  const noGit = call('diff_context', { path: plain });
  assert.equal(noGit.isError, true);
  assert.match(noGit.content[0].text, /needs a git repository/);
});

test('diff_context and estimate_tokens', () => {
  const dir = repo({ 'CLAUDE.md': P });
  write(dir, { 'CLAUDE.md': `${P}\n`.repeat(10) });
  const d = call('diff_context', {}, ctx(dir)).structuredContent;
  assert.equal(d.base.startsWith('main') || d.base.startsWith('HEAD'), true);
  assert.ok(d.agents[0].change > 100);
  assert.equal(d.agents[0].files[0].path, 'CLAUDE.md');
  const e = call('estimate_tokens', { text: 'The quick brown fox jumps over the lazy dog.' }).structuredContent;
  assert.equal(e.tokens, 10);
});

test('the bin speaks MCP over stdio and prints nothing else', async () => {
  const dir = repo({ 'CLAUDE.md': P });
  const child = spawn(process.execPath, [BIN, 'mcp'], { cwd: dir });
  let out = '';
  let err = '';
  child.stdout.on('data', (d) => (out += d));
  child.stderr.on('data', (d) => (err += d));
  const msgs = [
    { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 't', version: '1' } } },
    { jsonrpc: '2.0', method: 'notifications/initialized' },
    { jsonrpc: '2.0', id: 2, method: 'tools/list' },
    { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'measure_context', arguments: { agents: ['claude-code'] } } },
  ];
  child.stdin.write(msgs.map((m) => JSON.stringify(m)).join('\n') + '\nnot json\n');
  child.stdin.end();
  await new Promise((r) => child.on('close', r));
  const lines = out.trim().split('\n').map((l) => JSON.parse(l));
  assert.deepEqual(lines.map((l) => l.id), [1, 2, 3, null]);
  assert.equal(lines[2].result.structuredContent.agents[0].id, 'claude-code');
  assert.equal(lines[3].error.code, -32700);
  assert.equal(err, '');
});
