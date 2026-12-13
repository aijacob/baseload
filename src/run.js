// The pieces most callers want in one place: scan a project, attach
// findings, sections and the budget verdict.

import { readFileSync } from 'node:fs';
import { evaluateBudget } from './budget.js';
import { loadConfig } from './config.js';
import { diffScans, increaseViolations } from './diff.js';
import { collectFindings, heaviestSections } from './findings.js';
import { gitRefFS, gitTry, userMounts, workingTreeFS } from './fs.js';
import { scan } from './scan.js';

export const VERSION = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;

/**
 * @param {object} o
 * @param {string} o.root              project root (absolute)
 * @param {string} [o.from]            start directory, root-relative
 * @param {string|null} [o.ref]        git ref to read instead of the working tree
 * @param {string[]|null} [o.agents]
 * @param {boolean} [o.user]           include ~/.claude and ~/.codex
 * @param {number|null} [o.budget]     one budget for every agent, overrides the config
 * @param {number} [o.top]
 * @param {object} [o.config]          use these settings instead of reading .baseload.json
 * @param {import('./fs.js').ProjectFS} [o.fs]  use this view instead of opening one
 */
export function analyze(o) {
  const fs = o.fs || (o.ref ? gitRefFS(o.root, o.ref) : workingTreeFS(o.root));
  let config = o.config;
  let warnings = [];
  let configFound = !!o.config;
  if (!config) {
    const loaded = loadConfig(fs);
    config = loaded.config;
    warnings = loaded.warnings;
    configFound = loaded.found;
  }
  if (o.budget != null) config = { ...config, budget: { '*': o.budget } };

  const result = scan({ fs, from: o.from || '', config, agents: o.agents || null, userMounts: o.user ? userMounts() : null });
  const findings = collectFindings(result, config);
  const sections = heaviestSections(result, { top: o.top, tokenScale: config.tokenScale });
  const budget = evaluateBudget(result, config);
  const errors = findings.filter((f) => f.level === 'error').length;

  return {
    baseload: VERSION,
    source: result.source,
    from: result.from,
    agents: result.agents,
    findings,
    sections,
    budget,
    config,
    configFound,
    warnings,
    ok: budget.ok && errors === 0,
  };
}

/**
 * Pick the ref to compare against when none is given.
 * @param {string} root
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {string|null}
 */
export function defaultBaseRef(root, env = process.env) {
  const candidates = [];
  if (env.GITHUB_BASE_REF) candidates.push(`origin/${env.GITHUB_BASE_REF}`);
  const head = gitTry(root, ['symbolic-ref', '--quiet', '--short', 'refs/remotes/origin/HEAD']);
  if (head) candidates.push(head);
  candidates.push('origin/main', 'origin/master', 'main', 'master');
  for (const c of candidates) if (gitTry(root, ['rev-parse', '--verify', '--quiet', `${c}^{commit}`])) return c;
  return null;
}

/**
 * Compare a base ref with the working tree (or another ref).
 * The head's settings are used for both sides, so the two numbers are
 * measured the same way.
 * @param {object} o
 * @param {string} o.root
 * @param {string} o.base             git ref
 * @param {string|null} [o.headRef]   default: the working tree
 * @param {boolean} [o.mergeBase]     compare against the merge base with HEAD when there is one (default true)
 * @param {number|null} [o.maxIncrease]
 */
export function compare(o) {
  const head = analyze({ ...o, ref: o.headRef || null });
  let baseRef = o.base;
  let baseLabel = o.base;
  if (o.mergeBase !== false) {
    const mb = gitTry(o.root, ['merge-base', o.base, o.headRef || 'HEAD']);
    if (mb) baseRef = mb;
  }
  const sha = gitTry(o.root, ['rev-parse', '--short', `${baseRef}^{commit}`]);
  if (sha && !baseLabel.startsWith(sha)) baseLabel = `${o.base} (${sha})`;

  const baseFs = gitRefFS(o.root, baseRef);
  const baseScan = scan({
    fs: baseFs,
    from: o.from || '',
    config: head.config,
    agents: o.agents || null,
    userMounts: o.user ? userMounts() : null,
  });
  const d = diffScans({ ...baseScan, source: baseLabel }, head);
  // Findings this change introduced: present now, absent at the base.
  const known = new Set(collectFindings(baseScan, head.config).map((f) => `${f.id}|${f.path}|${f.message}`));
  const newFindings = head.findings.filter((f) => !known.has(`${f.id}|${f.path}|${f.message}`));
  const maxIncrease = o.maxIncrease != null ? o.maxIncrease : head.config.maxIncrease;
  const violations = increaseViolations(d, maxIncrease);
  return {
    baseload: VERSION,
    base: baseLabel,
    head: head.source,
    agents: d.agents,
    maxIncrease: maxIncrease == null ? null : maxIncrease,
    violations,
    newFindings,
    report: head,
    ok: violations.length === 0 && head.budget.ok,
  };
}
