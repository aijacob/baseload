// Markdown output for job summaries and pull request comments.

import { fmt, fmtDelta } from '../tokens.js';

export const MARKER = '<!-- baseload-report -->';

const esc = (s) => String(s).replace(/\|/g, '\\|');
const code = (s) => `\`${String(s).replace(/`/g, "'")}\``;

function findingsList(findings, levels) {
  const out = [];
  for (const f of findings) {
    if (!levels.includes(f.level)) continue;
    const loc = f.line ? `${f.path}:${f.line}` : f.path;
    out.push(`- **${f.level}** ${code(loc)}: ${f.message}${f.hint ? ` ${f.hint}` : ''}`);
  }
  return out;
}

/**
 * @param {ReturnType<import('../run.js').analyze>} report
 */
export function renderReportMd(report) {
  const out = [MARKER, '### baseload', ''];
  if (!report.agents.length) {
    out.push('No agent instruction files found.');
    return out.join('\n') + '\n';
  }
  out.push('Tokens each agent loads before the first prompt.', '');
  out.push('| Agent | Always loaded | On demand | Budget | |', '| :- | -: | -: | -: | :- |');
  for (const a of report.agents) {
    const b = report.budget.rows.find((r) => r.id === a.id);
    const budget = b && b.budget != null ? fmt(b.budget) : '';
    const verdict = b && b.budget != null ? (b.over ? `over by ${fmt(b.over)}` : 'ok') : '';
    out.push(`| ${esc(a.label)} | ${fmt(a.always)} | ${fmt(a.onDemand)} | ${budget} | ${verdict} |`);
  }
  out.push('');
  if (report.sections.length) {
    out.push('<details><summary>Heaviest sections in always-loaded files</summary>', '', '| Tokens | Where | Section |', '| -: | :- | :- |');
    for (const s of report.sections) out.push(`| ${fmt(s.tokens)} | ${code(`${s.path}:${s.line}`)} | ${esc(s.title)} |`);
    out.push('', '</details>', '');
  }
  const list = findingsList(report.findings, ['error', 'warn', 'info']);
  if (list.length) out.push('**Findings**', '', ...list, '');
  out.push('<sub>Token counts are estimates. System prompts, tool definitions and MCP servers are not counted.</sub>');
  return out.join('\n') + '\n';
}

/**
 * @param {ReturnType<import('../run.js').compare>} d
 */
export function renderDiffMd(d) {
  const out = [MARKER, '### baseload', ''];
  if (!d.agents.length) {
    out.push('No agent instruction files on either side.');
    return out.join('\n') + '\n';
  }
  const grew = d.agents.filter((a) => a.delta > 0);
  const shrank = d.agents.filter((a) => a.delta < 0);
  if (!grew.length && !shrank.length) out.push('This change does not touch what agents load before the first prompt.', '');
  else if (grew.length && !shrank.length) out.push('This change adds to what agents load before the first prompt.', '');
  else if (shrank.length && !grew.length) out.push('This change trims what agents load before the first prompt.', '');
  else out.push('This change moves what agents load before the first prompt.', '');

  out.push('| Agent | Before | After | Change | Budget | |', '| :- | -: | -: | -: | -: | :- |');
  for (const a of d.agents) {
    const b = d.report.budget.rows.find((r) => r.id === a.id);
    const v = d.violations.find((x) => x.id === a.id);
    const budget = b && b.budget != null ? fmt(b.budget) : '';
    let verdict = b && b.budget != null ? 'ok' : '';
    if (b && b.over) verdict = `over by ${fmt(b.over)}`;
    if (v) verdict = `${verdict && verdict !== 'ok' ? `${verdict}, ` : ''}grew more than ${fmt(v.limit)}`;
    out.push(`| ${esc(a.label)} | ${fmt(a.before)} | ${fmt(a.after)} | ${a.delta === 0 ? '0' : `**${fmtDelta(a.delta)}**`} | ${budget} | ${verdict} |`);
  }
  out.push('');

  const changed = d.agents.filter((a) => a.changes.length);
  if (changed.length) {
    out.push('<details><summary>What changed</summary>', '');
    for (const a of changed) {
      out.push(`**${esc(a.label)}**`, '', '| Change | File | |', '| -: | :- | :- |');
      for (const ch of a.changes) out.push(`| ${fmtDelta(ch.delta)} | ${code(ch.path)} | ${ch.part === 'listing' ? `${ch.status} (description)` : ch.status} |`);
      out.push('');
    }
    out.push('</details>', '');
  }

  // Errors always, warnings only when this change introduced them.
  const fresh = new Set(d.newFindings || d.report.findings);
  const shown = d.report.findings.filter((f) => f.level === 'error' || (f.level === 'warn' && fresh.has(f)));
  const list = findingsList(shown, ['error', 'warn']);
  if (list.length) out.push('**Findings**', '', ...list, '');
  out.push(`<sub>Compared with ${code(d.base)}. Token counts are estimates. System prompts, tool definitions and MCP servers are not counted.</sub>`);
  return out.join('\n') + '\n';
}
