# How tokens are estimated

baseload has no dependencies and makes no network calls, so it does not run a real tokenizer. It estimates.

## The method

`src/tokens.js` walks the text once and counts a dozen cheap features: runs of letters, long words, camelCase steps, digits, punctuation, repeated punctuation, newlines, indentation and non-ASCII characters. Each feature has a weight. The weights were fitted by least squares against the `o200k_base` tokenizer on 499 real instruction files (CLAUDE.md, AGENTS.md, Cursor rules, Copilot instruction files and SKILL.md files from public repositories).

## How close it is

Measured on 282 instruction files from nine public repositories that were not used for fitting (616,832 tokens in total):

| | Median error | 90th percentile | Worst file | All files together |
| :- | -: | -: | -: | -: |
| baseload | 2.1% | 5.5% | 12.3% | 0.5% |
| characters / 4 | 11.4% | 25.2% | 36.8% | 11.5% |

Across all 1,281 files measured, including the ones used for fitting, the worst single file was off by 22.2%. Files that are mostly tables, long URLs or non-English text sit at the wide end.

Run the measurement yourself on any folder of instruction files:

```bash
npm install --no-save gpt-tokenizer
node scripts/estimator-check.mjs path/to/folder
```

## What this means for you

- **Budgets and diffs are reliable.** They compare one estimate with another made the same way, and the same text always gets the same number. A pull request that adds 400 tokens shows up as roughly 400 more, whatever the absolute error.
- **Absolute numbers are approximate.** The reference is an OpenAI tokenizer. Claude models, Gemini and others split text differently, and the same file can come out noticeably higher or lower on them. If you know the ratio for your model, set `tokenScale` in `.baseload.json` and every number is multiplied by it.
- **It is not billing.** Providers cache repeated prefixes, so the price of always-loaded context is lower than the token count suggests. What it costs you in full is room in the context window and the model's attention, in every session.
