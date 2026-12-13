// Offline token estimator. No tokenizer, no network, no dependencies.
//
// A linear model over cheap text features, fitted against the o200k_base
// tokenizer on 499 real instruction files (CLAUDE.md, AGENTS.md, Cursor
// rules, Copilot instructions, SKILL.md).
//
// Checked on 282 files from nine repositories it was never fitted on:
// median error 2.1%, 90th percentile 5.5%, worst file 12.3%, and 0.5% off
// on the total. The usual "characters / 4" shortcut scores 11.4%, 25.2%,
// 36.8% and 11.5% on the same files. docs/ESTIMATOR.md has the method and
// scripts/estimator-check.mjs reruns the measurement.
//
// Budgets and diffs compare an estimate with an estimate, so what matters
// most is that the same text always gets the same number. It does.

const W = {
  word: 1.0, // every run of letters
  longExtra: 0.054, // each letter past the 7th in a run
  longWord: 0.131, // each run longer than 7 letters
  camelHump: 0.649, // each lower-to-upper step inside a run (fooBar)
  digitRun: 0.439, // every run of digits
  digit: 0.857, // each digit
  punct: 0.69, // each ASCII punctuation or symbol character
  punctRepeat: -0.459, // ...minus when it repeats the one before (----, ```)
  newline: 0.576,
  indent: 0.028, // each space or tab past the first in a run
  nonAscii: 0.754, // each non-ASCII code point
  upper: 0.032, // each letter in an ALL CAPS run
};

const SEGMENT = /[A-Za-z]+|[0-9]+|\n|[ \t\r]+|[^\sA-Za-z0-9]/gu;
const HUMP = /[a-z][A-Z]/g;

/**
 * Estimate the token count of a string.
 * @param {string} text
 * @param {number} [scale] multiplier from the `tokenScale` setting
 * @returns {number} whole tokens, never negative
 */
export function estimateTokens(text, scale = 1) {
  if (!text) return 0;
  let total = 0;
  let prev = '';
  SEGMENT.lastIndex = 0;
  let m;
  while ((m = SEGMENT.exec(text))) {
    const s = m[0];
    const c = s.charCodeAt(0);
    if ((c >= 65 && c <= 90) || (c >= 97 && c <= 122)) {
      total += W.word;
      if (s.length > 7) total += W.longWord + W.longExtra * (s.length - 7);
      const humps = s.match(HUMP);
      if (humps) total += W.camelHump * humps.length;
      if (s.length > 1 && s === s.toUpperCase()) total += W.upper * s.length;
    } else if (c >= 48 && c <= 57) {
      total += W.digitRun + W.digit * s.length;
    } else if (s === '\n') {
      total += W.newline;
    } else if (c === 32 || c === 9 || c === 13) {
      if (s.length > 1) total += W.indent * (s.length - 1);
    } else if (c < 128) {
      total += W.punct;
      if (s === prev) total += W.punctRepeat;
    } else {
      total += W.nonAscii;
    }
    prev = s;
  }
  const n = Math.round(total * (Number.isFinite(scale) && scale > 0 ? scale : 1));
  return n < 1 ? 1 : n;
}

/** Format a token count with thousands separators: 12480 -> "12,480". */
export function fmt(n) {
  const s = String(Math.abs(Math.round(n)));
  const out = s.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return n < 0 ? `-${out}` : out;
}

/** Format a signed delta: 412 -> "+412", -80 -> "-80", 0 -> "0". */
export function fmtDelta(n) {
  if (n === 0) return '0';
  return n > 0 ? `+${fmt(n)}` : fmt(n);
}
