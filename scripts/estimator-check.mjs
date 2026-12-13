#!/usr/bin/env node
// Measure the offline estimator against a real tokenizer on a folder of
// instruction files. Development only: needs `gpt-tokenizer`, which is not
// a dependency of baseload.
//
//   npm install --no-save gpt-tokenizer
//   node scripts/estimator-check.mjs path/to/folder [more folders]

import fs from 'node:fs';
import path from 'node:path';
import { estimateTokens } from '../src/tokens.js';

let encode;
try {
  ({ encode } = await import('gpt-tokenizer/encoding/o200k_base'));
} catch {
  console.error('gpt-tokenizer is not installed. Run: npm install --no-save gpt-tokenizer');
  process.exit(2);
}

const WANT = /(^|\/)(CLAUDE(\.local)?\.md|AGENTS(\.override)?\.md|SKILL\.md|copilot-instructions\.md|\.cursorrules|\.clinerules)$|\.mdc$|\.instructions\.md$/;
const roots = process.argv.slice(2);
if (!roots.length) {
  console.error('usage: node scripts/estimator-check.mjs <folder> [more folders]');
  process.exit(2);
}

const files = [];
function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === '.git' || e.name === 'node_modules') continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p);
    else if (e.isFile() && WANT.test(p.split(path.sep).join('/'))) files.push(p);
  }
}
roots.forEach(walk);

const rows = [];
for (const f of files) {
  const text = fs.readFileSync(f, 'utf8');
  if (text.length < 200) continue;
  const real = encode(text).length;
  rows.push({ real, est: estimateTokens(text), quarter: text.length / 4 });
}
if (!rows.length) {
  console.error('no instruction files of 200 characters or more found');
  process.exit(1);
}

function stats(pick) {
  const abs = rows.map((r) => Math.abs(pick(r) - r.real) / r.real).sort((a, b) => a - b);
  const q = (p) => abs[Math.min(abs.length - 1, Math.floor(p * abs.length))];
  const total = rows.reduce((s, r) => s + r.real, 0);
  const totalEst = rows.reduce((s, r) => s + pick(r), 0);
  const pct = (x) => `${(x * 100).toFixed(1)}%`;
  return { median: pct(q(0.5)), p90: pct(q(0.9)), worst: pct(abs[abs.length - 1]), 'all files together': pct(Math.abs(totalEst - total) / total) };
}

console.log(`${rows.length} files, ${rows.reduce((s, r) => s + r.real, 0).toLocaleString('en-US')} tokens (o200k_base)`);
console.table({ baseload: stats((r) => r.est), 'characters / 4': stats((r) => r.quarter) });
