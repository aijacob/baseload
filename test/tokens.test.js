import assert from 'node:assert/strict';
import { test } from 'node:test';
import { estimateTokens, fmt, fmtDelta } from '../src/tokens.js';

test('empty text costs nothing, any text costs at least one token', () => {
  assert.equal(estimateTokens(''), 0);
  assert.equal(estimateTokens(null), 0);
  assert.equal(estimateTokens('a'), 1);
});

test('the same text always gets the same number', () => {
  const t = 'Run `pnpm test` before every commit.\n\n- never push to main\n- keep PRs small\n';
  assert.equal(estimateTokens(t), estimateTokens(t));
});

test('estimates land near real tokenizer counts for plain prose', () => {
  // o200k_base gives 10 and 22 tokens for these two strings.
  assert.ok(Math.abs(estimateTokens('The quick brown fox jumps over the lazy dog.') - 10) <= 2);
  const prose = 'Always use TypeScript strict mode. Never use default exports. Prefer named functions over arrow functions at module level.';
  assert.ok(Math.abs(estimateTokens(prose) - 22) <= 3, String(estimateTokens(prose)));
});

test('more text never costs less', () => {
  const a = 'Use pnpm.';
  assert.ok(estimateTokens(`${a} Never use npm or yarn in this repository.`) > estimateTokens(a));
});

test('repeated punctuation is cheaper than varied punctuation', () => {
  assert.ok(estimateTokens('-'.repeat(40)) < estimateTokens('-=+*/&%$#@!~^|'.repeat(3)));
});

test('tokenScale multiplies the estimate and bad values are ignored', () => {
  const t = 'word '.repeat(200);
  assert.equal(estimateTokens(t, 2), estimateTokens(t) * 2);
  assert.equal(estimateTokens(t, 0), estimateTokens(t));
  assert.equal(estimateTokens(t, NaN), estimateTokens(t));
});

test('number formatting', () => {
  assert.equal(fmt(0), '0');
  assert.equal(fmt(999), '999');
  assert.equal(fmt(12480), '12,480');
  assert.equal(fmt(1234567), '1,234,567');
  assert.equal(fmtDelta(412), '+412');
  assert.equal(fmtDelta(-1080), '-1,080');
  assert.equal(fmtDelta(0), '0');
});
