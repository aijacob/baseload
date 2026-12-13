// `baseload init`: write a budget from what the project loads today, and
// optionally the GitHub workflow that enforces it.

import fs from 'node:fs';
import path from 'node:path';
import { suggestBudget } from './budget.js';
import { CONFIG_FILE } from './config.js';

const SCHEMA = 'https://raw.githubusercontent.com/aijacob/baseload/main/schema/baseload.schema.json';
const WORKFLOW = '.github/workflows/baseload.yml';

export function workflowText(version) {
  return `name: baseload
on:
  pull_request:
permissions:
  contents: read
  pull-requests: write
jobs:
  baseload:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
      - uses: aijacob/baseload@v${version}
`;
}

/**
 * @param {object} o
 * @param {string} o.root
 * @param {ReturnType<import('./run.js').analyze>} o.report
 * @param {boolean} [o.workflow]  also write .github/workflows/baseload.yml
 * @param {boolean} [o.skill]     also copy the skill into .claude/skills/baseload
 * @param {boolean} [o.force]
 * @param {string} o.version
 * @returns {{ wrote: string[], kept: string[], budget: Record<string, number> }}
 */
export function init({ root, report, workflow = false, skill = false, force = false, version }) {
  const wrote = [];
  const kept = [];
  const budget = suggestBudget(report);

  if (skill) {
    const rel = '.claude/skills/baseload/SKILL.md';
    const dest = path.join(root, rel);
    if (fs.existsSync(dest) && !force) kept.push(rel);
    else {
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.copyFileSync(new URL('../skills/baseload/SKILL.md', import.meta.url), dest);
      wrote.push(rel);
    }
  }

  const configPath = path.join(root, CONFIG_FILE);
  if (fs.existsSync(configPath) && !force) kept.push(CONFIG_FILE);
  else {
    const body = { $schema: SCHEMA, budget, maxIncrease: 500 };
    fs.writeFileSync(configPath, `${JSON.stringify(body, null, 2)}\n`);
    wrote.push(CONFIG_FILE);
  }

  if (workflow) {
    const wfPath = path.join(root, WORKFLOW);
    if (fs.existsSync(wfPath) && !force) kept.push(WORKFLOW);
    else {
      fs.mkdirSync(path.dirname(wfPath), { recursive: true });
      fs.writeFileSync(wfPath, workflowText(version));
      wrote.push(WORKFLOW);
    }
  }
  return { wrote, kept, budget };
}
