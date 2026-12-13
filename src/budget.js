// Budgets apply to always-loaded tokens, per agent.

/**
 * @param {{ budget?: Record<string, number> }} config
 * @param {string} agentId
 * @returns {number|null}
 */
export function budgetFor(config, agentId) {
  const b = config.budget;
  if (!b) return null;
  if (agentId in b) return b[agentId];
  if ('*' in b) return b['*'];
  return null;
}

/**
 * @param {{ agents: any[] }} result
 * @param {object} config
 * @returns {{ rows: { id: string, label: string, always: number, budget: number|null, over: number }[], ok: boolean, any: boolean }}
 */
export function evaluateBudget(result, config) {
  const rows = result.agents.map((a) => {
    const budget = budgetFor(config, a.id);
    return { id: a.id, label: a.label, always: a.always, budget, over: budget != null && a.always > budget ? a.always - budget : 0 };
  });
  return { rows, ok: rows.every((r) => r.over === 0), any: rows.some((r) => r.budget != null) };
}

/**
 * Suggest budgets from what a project loads today: current size plus ten
 * percent, rounded up to the next 100 tokens.
 * @param {{ agents: any[] }} result
 * @returns {Record<string, number>}
 */
export function suggestBudget(result) {
  const out = {};
  for (const a of result.agents) out[a.id] = Math.max(500, Math.ceil((a.always * 1.1) / 100) * 100);
  return out;
}
