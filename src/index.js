// Library entry point.
//
//   import { analyze } from '@aijacob/baseload';
//   const report = analyze({ root: process.cwd() });
//   console.log(report.agents.map((a) => [a.label, a.always]));

export { VERSION, analyze, compare, defaultBaseRef } from './run.js';
export { scan } from './scan.js';
export { collectFindings, heaviestSections } from './findings.js';
export { diffScans, increaseViolations } from './diff.js';
export { budgetFor, evaluateBudget, suggestBudget } from './budget.js';
export { loadConfig, validate as validateConfig, CONFIG_FILE } from './config.js';
export { estimateTokens } from './tokens.js';
export { workingTreeFS, gitRefFS, memoryFS, locateProject } from './fs.js';
export { renderReport, renderCheck, renderDiff } from './report/text.js';
export { renderReportMd, renderDiffMd } from './report/markdown.js';
export { run } from './cli.js';
