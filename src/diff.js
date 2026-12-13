// Compare two scans: what a change adds to, or removes from, the tokens
// every session loads.

/**
 * @param {{ agents: any[] }} base
 * @param {{ agents: any[] }} head
 */
export function diffScans(base, head) {
  const ids = [];
  for (const a of head.agents) ids.push(a.id);
  for (const a of base.agents) if (!ids.includes(a.id)) ids.push(a.id);

  const agents = ids.map((id) => {
    const b = base.agents.find((a) => a.id === id);
    const h = head.agents.find((a) => a.id === id);
    const before = b ? b.always : 0;
    const after = h ? h.always : 0;
    const index = (agent, load) => {
      const m = new Map();
      if (agent) for (const e of agent.entries) if (e.load === load) m.set(`${e.path}|${e.part}`, e);
      return m;
    };
    const bAlways = index(b, 'always');
    const hAlways = index(h, 'always');
    const bDemand = index(b, 'on-demand');
    const hDemand = index(h, 'on-demand');

    const changes = [];
    for (const key of new Set([...bAlways.keys(), ...hAlways.keys()])) {
      const eb = bAlways.get(key);
      const eh = hAlways.get(key);
      const tb = eb ? eb.tokens : 0;
      const th = eh ? eh.tokens : 0;
      if (tb === th) continue;
      const e = eh || eb;
      let status = 'changed';
      if (!eb) status = bDemand.has(key) ? 'now always loaded' : 'added';
      else if (!eh) status = hDemand.has(key) ? 'moved on demand' : 'removed';
      changes.push({ path: e.path, part: e.part, before: tb, after: th, delta: th - tb, status });
    }
    changes.sort((x, y) => Math.abs(y.delta) - Math.abs(x.delta) || x.path.localeCompare(y.path));

    return {
      id,
      label: (h || b).label,
      before,
      after,
      delta: after - before,
      onDemandBefore: b ? b.onDemand : 0,
      onDemandAfter: h ? h.onDemand : 0,
      changes,
    };
  });

  return { base: base.source, head: head.source, agents };
}

/**
 * @param {ReturnType<typeof diffScans>} d
 * @param {number|null|undefined} maxIncrease
 * @returns {{ id: string, label: string, delta: number, limit: number }[]}
 */
export function increaseViolations(d, maxIncrease) {
  if (maxIncrease == null) return [];
  return d.agents.filter((a) => a.delta > maxIncrease).map((a) => ({ id: a.id, label: a.label, delta: a.delta, limit: maxIncrease }));
}
