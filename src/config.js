// `.baseload.json` loading and validation.
//
// A file that is not valid JSON is an error: baseload is a gate, and a gate
// that silently ignores its own settings passes things it should stop.
// A single bad field is a warning and falls back to its default.

export const CONFIG_FILE = '.baseload.json';
export const BUILT_IN = ['claude-code', 'codex', 'cursor', 'copilot'];

const KNOWN = new Set(['$schema', 'budget', 'maxIncrease', 'agents', 'ignore', 'tokenScale', 'custom']);

export class ConfigError extends Error {
  constructor(message) {
    super(message);
    this.code = 'CONFIG';
  }
}

/**
 * @param {import('./fs.js').ProjectFS} fs
 * @returns {{ config: object, warnings: string[], found: boolean }}
 */
export function loadConfig(fs) {
  const raw = fs.read(CONFIG_FILE);
  if (raw == null) return { config: {}, warnings: [], found: false };
  let data;
  try {
    data = JSON.parse(raw);
  } catch (e) {
    throw new ConfigError(`${CONFIG_FILE} is not valid JSON: ${e.message}`);
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new ConfigError(`${CONFIG_FILE} must contain a JSON object`);
  const { config, warnings } = validate(data);
  return { config, warnings, found: true };
}

const isCount = (v) => typeof v === 'number' && Number.isFinite(v) && v >= 0;
const isStrings = (v) => Array.isArray(v) && v.every((x) => typeof x === 'string');

export function validate(data) {
  const warnings = [];
  const config = {};
  for (const k of Object.keys(data)) if (!KNOWN.has(k)) warnings.push(`unknown setting "${k}" ignored`);

  if (data.budget !== undefined) {
    if (isCount(data.budget) && data.budget > 0) config.budget = { '*': Math.round(data.budget) };
    else if (data.budget && typeof data.budget === 'object' && !Array.isArray(data.budget)) {
      const b = {};
      for (const [k, v] of Object.entries(data.budget)) {
        if (isCount(v) && v > 0) b[k] = Math.round(v);
        else warnings.push(`budget for "${k}" must be a positive number, ignored`);
      }
      if (Object.keys(b).length) config.budget = b;
    } else warnings.push('"budget" must be a number or an object of numbers, ignored');
  }

  if (data.maxIncrease !== undefined) {
    if (isCount(data.maxIncrease)) config.maxIncrease = Math.round(data.maxIncrease);
    else warnings.push('"maxIncrease" must be a number of tokens, ignored');
  }

  if (data.agents !== undefined) {
    if (isStrings(data.agents) && data.agents.length) config.agents = data.agents;
    else warnings.push('"agents" must be a list of agent ids, ignored');
  }

  if (data.ignore !== undefined) {
    if (isStrings(data.ignore)) config.ignore = data.ignore;
    else warnings.push('"ignore" must be a list of globs, ignored');
  }

  if (data.tokenScale !== undefined) {
    if (typeof data.tokenScale === 'number' && data.tokenScale >= 0.1 && data.tokenScale <= 10) config.tokenScale = data.tokenScale;
    else warnings.push('"tokenScale" must be a number between 0.1 and 10, ignored');
  }

  if (data.custom !== undefined) {
    if (data.custom && typeof data.custom === 'object' && !Array.isArray(data.custom)) {
      const custom = {};
      for (const [id, def] of Object.entries(data.custom)) {
        if (BUILT_IN.includes(id)) {
          warnings.push(`custom agent "${id}" clashes with a built-in agent, ignored`);
          continue;
        }
        if (!/^[a-z0-9][a-z0-9-]*$/.test(id)) {
          warnings.push(`custom agent id "${id}" must be lowercase letters, digits and dashes, ignored`);
          continue;
        }
        if (!def || typeof def !== 'object' || (def.always !== undefined && !isStrings(def.always)) || (def.onDemand !== undefined && !isStrings(def.onDemand))) {
          warnings.push(`custom agent "${id}" needs "always" and "onDemand" lists of globs, ignored`);
          continue;
        }
        custom[id] = {
          label: typeof def.label === 'string' && def.label.trim() ? def.label.trim() : id,
          always: def.always || [],
          onDemand: def.onDemand || [],
        };
      }
      if (Object.keys(custom).length) config.custom = custom;
    } else warnings.push('"custom" must be an object, ignored');
  }

  return { config, warnings };
}
