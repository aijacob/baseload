// Custom agents from `.baseload.json`, for tools baseload has no built-in
// model for. You declare which files load always and which load on demand.
//
//   "custom": {
//     "gemini": { "label": "Gemini CLI", "always": ["GEMINI.md"], "onDemand": ["**/GEMINI.md"] }
//   }

import { globToRegExp } from '../glob.js';
import { Collector } from './common.js';

export function scanCustom(ctx, id, def) {
  const c = new Collector(id, def.label || id, ctx);
  const files = ctx.fs.list().filter((f) => !f.startsWith('~/'));
  const pick = (globs) => {
    const res = (globs || []).map((g) => globToRegExp(g));
    return files.filter((f) => res.some((re) => re.test(f)));
  };
  for (const f of pick(def.always)) {
    const t = ctx.fs.read(f);
    if (t && t.trim()) c.add({ path: f, load: 'always', text: t, reason: 'listed under "always" in .baseload.json' });
  }
  for (const f of pick(def.onDemand)) {
    const t = ctx.fs.read(f);
    if (t && t.trim()) c.add({ path: f, load: 'on-demand', text: t, reason: 'listed under "onDemand" in .baseload.json' });
  }
  c.skip('anything this tool loads that is not listed in .baseload.json');
  return c.result();
}
