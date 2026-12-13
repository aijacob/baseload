// Run the agent models over a project view.

import * as claudeCode from './agents/claude-code.js';
import * as codex from './agents/codex.js';
import * as copilot from './agents/copilot.js';
import * as cursor from './agents/cursor.js';
import { scanCustom } from './agents/custom.js';
import { BUILT_IN } from './config.js';
import { mountFS, withIgnore } from './fs.js';
import { matcher } from './glob.js';

const MODELS = { 'claude-code': claudeCode, codex, cursor, copilot };

export class UsageError extends Error {
  constructor(message) {
    super(message);
    this.code = 'USAGE';
  }
}

/**
 * @param {object} o
 * @param {import('./fs.js').ProjectFS} o.fs
 * @param {string} [o.from]       start directory, root-relative, "" for the root
 * @param {object} [o.config]     validated settings from .baseload.json
 * @param {string[]|null} [o.agents]  ids to report on, overrides config and detection
 * @param {{ prefix: string, fs: import('./fs.js').ProjectFS }[]|null} [o.userMounts]  include user-level files
 */
export function scan({ fs, from = '', config = {}, agents = null, userMounts = null }) {
  let view = fs;
  if (config.ignore && config.ignore.length) view = withIgnore(view, matcher(config.ignore));
  if (userMounts) view = mountFS(view, userMounts);

  const start = from.replace(/\\/g, '/').replace(/^\.\/?/, '').replace(/\/+$/, '');
  const ctx = { fs: view, from: start, scale: config.tokenScale || 1, user: !!userMounts };
  const files = view.list();
  const custom = config.custom || {};
  const wanted = agents && agents.length ? agents : config.agents || null;

  if (wanted) {
    const unknown = wanted.filter((id) => !BUILT_IN.includes(id) && !(id in custom));
    if (unknown.length)
      throw new UsageError(`unknown agent "${unknown[0]}". Known: ${[...BUILT_IN, ...Object.keys(custom)].join(', ')}`);
  }

  const results = [];
  for (const id of BUILT_IN) {
    const model = MODELS[id];
    if (wanted ? wanted.includes(id) : model.detect(files)) results.push(model.scan(ctx));
  }
  for (const [id, def] of Object.entries(custom)) {
    if (wanted && !wanted.includes(id)) continue;
    const r = scanCustom(ctx, id, def);
    if (wanted || r.entries.length) results.push(r);
  }

  return { source: fs.label, from: start, agents: results };
}
