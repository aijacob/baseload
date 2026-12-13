// Terminal output. Plain ASCII, so it reads the same in PowerShell, cmd,
// CI logs and a pipe.

import { fmt, fmtDelta } from '../tokens.js';

const CODES = { bold: 1, dim: 2, red: 31, green: 32, yellow: 33, cyan: 36 };

export function painter(enabled) {
  const wrap = (code) => (s) => (enabled ? `\u001b[${code}m${s}\u001b[0m` : String(s));
  const p = {};
  for (const [k, v] of Object.entries(CODES)) p[k] = wrap(v);
  return p;
}

const left = (s, w) => String(s) + ' '.repeat(Math.max(0, w - String(s).length));
const right = (s, w) => ' '.repeat(Math.max(0, w - String(s).length)) + String(s);

function plural(n, one, many) {
  return `${fmt(n)} ${n === 1 ? one : many || `${one}s`}`;
}

function wrapText(text, width, indent) {
  const words = text.split(/\s+/);
  const lines = [];
  let cur = '';
  for (const w of words) {
    if (cur && cur.length + 1 + w.length > width) {
      lines.push(cur);
      cur = w;
    } else cur = cur ? `${cur} ${w}` : w;
  }
  if (cur) lines.push(cur);
  return lines.join(`\n${indent}`);
}

function header(report, c) {
  const where = report.from ? `, starting in ${report.from}/` : '';
  return `${c.bold('baseload')} ${c.dim(report.baseload)}  ${report.source}${where}`;
}

function summaryTable(report, c) {
  const rows = report.agents.map((a) => {
    const b = report.budget.rows.find((r) => r.id === a.id);
    let verdict = '';
    if (b && b.budget != null) verdict = b.over ? c.red(`over by ${fmt(b.over)}`) : c.green('ok');
    return [a.label, fmt(a.always), fmt(a.onDemand), String(a.files), b && b.budget != null ? fmt(b.budget) : '-', verdict];
  });
  const head = ['Agent', 'Always', 'On demand', 'Files', 'Budget', ''];
  const w = head.map((h, i) => Math.max(h.length, ...rows.map((r) => r[i].length)));
  const line = (r, style = (s) => s) =>
    `  ${style(left(r[0], w[0]))}  ${style(right(r[1], w[1]))}  ${style(right(r[2], w[2]))}  ${style(right(r[3], w[3]))}  ${style(right(r[4], w[4]))}  ${r[5]}`.trimEnd();
  return [line(head, c.dim), ...rows.map((r) => line(r))].join('\n');
}

function agentDetail(agent, c, all) {
  const out = [];
  out.push(`  ${c.bold(agent.label)}  ${fmt(agent.always)} tokens always loaded`);
  const always = agent.entries.filter((e) => e.load === 'always');
  const full = always.filter((e) => e.part === 'full');
  const listings = always.filter((e) => e.part === 'listing');
  const LIMIT = 15;
  let shown = full;
  let hidden = [];
  if (!all && full.length > LIMIT) {
    const keep = new Set([...full].sort((a, b) => b.tokens - a.tokens).slice(0, LIMIT));
    shown = full.filter((e) => keep.has(e));
    hidden = full.filter((e) => !keep.has(e));
  }
  const demand = agent.entries.filter((e) => e.load === 'on-demand');
  const visible = all ? [...shown, ...listings, ...demand] : shown;
  const pathW = Math.min(52, Math.max(12, ...visible.map((e) => e.path.length + (e.via ? 2 : 0))));
  for (const e of shown) {
    const p = (e.via ? '  ' : '') + e.path;
    out.push(`    ${right(fmt(e.tokens), 7)}  ${left(p, pathW)}  ${c.dim(e.reason)}`);
  }
  if (hidden.length) {
    const t = hidden.reduce((s, e) => s + e.tokens, 0);
    out.push(`    ${right(fmt(t), 7)}  ${c.dim(`${plural(hidden.length, 'smaller file')} (--all to list)`)}`);
  }
  if (listings.length) {
    if (all) {
      for (const e of listings) out.push(`    ${right(fmt(e.tokens), 7)}  ${left(e.path, pathW)}  ${c.dim(e.reason)}`);
    } else {
      const t = listings.reduce((s, e) => s + e.tokens, 0);
      out.push(`    ${right(fmt(t), 7)}  ${c.dim(`${plural(listings.length, 'description')} of skills, commands, subagents and rules`)}`);
    }
  }
  if (!always.length) out.push(`    ${c.dim('nothing is loaded at the start of a session')}`);

  if (demand.length) {
    if (all) {
      out.push(`    ${c.dim(`on demand, ${fmt(agent.onDemand)} tokens`)}`);
      for (const e of demand) {
        const scope = e.scope ? ` [${e.scope.join(', ')}]` : '';
        out.push(`    ${right(fmt(e.tokens), 7)}  ${left((e.via ? '  ' : '') + e.path, pathW)}  ${c.dim(e.reason + scope)}`);
      }
    } else {
      out.push(`    ${c.dim(`on demand: ${fmt(agent.onDemand)} tokens in ${plural(new Set(demand.map((e) => e.path)).size, 'file')} (--all to list)`)}`);
    }
  }
  return out.join('\n');
}

function findingsBlock(findings, c, labels, showAgents) {
  const out = [];
  const tag = { error: c.red('error'), warn: c.yellow('warn '), info: c.cyan('info ') };
  for (const f of findings) {
    const loc = f.line ? `${f.path}:${f.line}` : f.path;
    const who = showAgents ? `  ${c.dim(f.agents.map((id) => labels[id] || id).join(', '))}` : '';
    out.push(`  ${tag[f.level]}  ${c.bold(loc)}${who}`);
    out.push(`         ${wrapText(f.message, 78, '         ')}`);
    if (f.hint) out.push(`         ${c.dim(wrapText(f.hint, 78, '         '))}`);
  }
  return out.join('\n');
}

/**
 * @param {ReturnType<import('../run.js').analyze>} report
 * @param {{ color?: boolean, all?: boolean }} [opts]
 */
export function renderReport(report, opts = {}) {
  const c = painter(!!opts.color);
  const out = [header(report, c), ''];

  if (!report.agents.length) {
    out.push('  No agent instruction files found here.');
    out.push(`  ${c.dim('Looked for CLAUDE.md, AGENTS.md, .claude/, .cursor/rules, .cursorrules and .github/copilot-instructions.md.')}`);
    return out.join('\n') + '\n';
  }

  out.push(`  ${c.bold('Loaded before you type a word')}`, '');
  out.push(summaryTable(report, c), '');
  for (const a of report.agents) out.push(agentDetail(a, c, !!opts.all), '');

  if (report.sections.length) {
    out.push(`  ${c.bold('Heaviest sections in always-loaded files')}`);
    const w = Math.min(40, Math.max(...report.sections.map((s) => `${s.path}:${s.line}`.length)));
    for (const s of report.sections) out.push(`    ${right(fmt(s.tokens), 7)}  ${left(`${s.path}:${s.line}`, w)}  ${c.dim(s.title)}`);
    out.push('');
  }

  if (report.findings.length) {
    out.push(`  ${c.bold('Findings')}`);
    const labels = Object.fromEntries(report.agents.map((a) => [a.id, a.label]));
    out.push(findingsBlock(report.findings, c, labels, report.agents.length > 1), '');
  }

  const skipped = [...new Set(report.agents.flatMap((a) => a.unmeasured))];
  if (skipped.length) out.push(`  ${c.dim(wrapText(`Not counted: ${skipped.join('; ')}.`, 86, '  '))}`);
  out.push(`  ${c.dim('Token counts are estimates. Budgets and diffs compare like with like.')}`);
  if (!report.budget.any) out.push(`  ${c.dim('No budget set. Run `baseload init` to write one from these numbers.')}`);
  for (const w of report.warnings) out.push(`  ${c.yellow('config:')} ${w}`);
  return out.join('\n') + '\n';
}

/**
 * One line per problem, for `baseload check`.
 */
export function renderCheck(report, opts = {}) {
  const c = painter(!!opts.color);
  const out = [];
  for (const r of report.budget.rows) {
    if (r.budget == null) continue;
    if (r.over) out.push(`${c.red('over budget')}  ${r.label}: ${fmt(r.always)} tokens always loaded, budget ${fmt(r.budget)} (over by ${fmt(r.over)})`);
    else out.push(`${c.green('ok')}           ${r.label}: ${fmt(r.always)} of ${fmt(r.budget)} tokens`);
  }
  const errors = report.findings.filter((f) => f.level === 'error');
  for (const f of errors) out.push(`${c.red('error')}        ${f.line ? `${f.path}:${f.line}` : f.path}: ${f.message}`);
  if (!report.agents.length) out.push('No agent instruction files found here.');
  else if (!report.budget.any) out.push(c.dim('No budget set. Run `baseload init` to write one, or pass --budget <tokens>.'));
  for (const w of report.warnings) out.push(`${c.yellow('config:')} ${w}`);
  if (!report.ok) out.push(c.dim('Run `baseload` to see what loads and which sections are heaviest.'));
  return out.filter(Boolean).join('\n') + '\n';
}

/**
 * @param {ReturnType<import('../run.js').compare>} d
 * @param {{ color?: boolean }} [opts]
 */
export function renderDiff(d, opts = {}) {
  const c = painter(!!opts.color);
  const out = [`${c.bold('baseload diff')} ${c.dim(d.baseload)}  ${d.base} -> ${d.head}`, ''];
  if (!d.agents.length) {
    out.push('  No agent instruction files on either side.');
    return out.join('\n') + '\n';
  }
  const rows = d.agents.map((a) => [a.label, fmt(a.before), fmt(a.after), fmtDelta(a.delta)]);
  const head = ['Agent', 'Before', 'After', 'Change'];
  const w = head.map((h, i) => Math.max(h.length, ...rows.map((r) => r[i].length)));
  out.push(`  ${c.dim(`${left(head[0], w[0])}  ${right(head[1], w[1])}  ${right(head[2], w[2])}  ${right(head[3], w[3])}`)}`);
  d.agents.forEach((a, i) => {
    const r = rows[i];
    const delta = a.delta > 0 ? c.red(right(r[3], w[3])) : a.delta < 0 ? c.green(right(r[3], w[3])) : right(r[3], w[3]);
    out.push(`  ${left(r[0], w[0])}  ${right(r[1], w[1])}  ${right(r[2], w[2])}  ${delta}`);
  });
  out.push('');

  for (const a of d.agents) {
    if (!a.changes.length) continue;
    out.push(`  ${c.bold(a.label)}`);
    const pw = Math.min(46, Math.max(...a.changes.map((x) => x.path.length)));
    for (const ch of a.changes) {
      const what = ch.part === 'listing' ? `${ch.status} (description)` : ch.status;
      out.push(`    ${right(fmtDelta(ch.delta), 7)}  ${left(ch.path, pw)}  ${c.dim(what)}`);
    }
    out.push('');
  }
  if (d.agents.every((a) => !a.changes.length)) out.push(`  ${c.dim('Always-loaded context is unchanged.')}`, '');

  const fresh = (d.newFindings || []).filter((f) => f.level !== 'info');
  if (fresh.length) {
    out.push(`  ${c.bold('New findings')}`);
    const labels = Object.fromEntries(d.report.agents.map((a) => [a.id, a.label]));
    out.push(findingsBlock(fresh, c, labels, d.report.agents.length > 1), '');
  }

  for (const v of d.violations)
    out.push(`  ${c.red('too big')}  ${v.label} grew by ${fmt(v.delta)} tokens, more than the ${fmt(v.limit)} allowed per change (maxIncrease)`);
  for (const r of d.report.budget.rows)
    if (r.over) out.push(`  ${c.red('over budget')}  ${r.label}: ${fmt(r.always)} tokens always loaded, budget ${fmt(r.budget)}`);
  if (d.ok) {
    const parts = [];
    if (d.maxIncrease != null) parts.push(`no agent grew by more than ${fmt(d.maxIncrease)} tokens`);
    if (d.report.budget.any) parts.push('all budgets hold');
    if (parts.length) out.push(`  ${c.green('ok')}  ${parts.join(', ')}`);
  }
  for (const w of d.report.warnings) out.push(`  ${c.yellow('config:')} ${w}`);
  return out.join('\n').replace(/\n+$/, '') + '\n';
}
