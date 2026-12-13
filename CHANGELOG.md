# Changelog

## 0.1.1

- README images, logo and links use full URLs, so they show on npmjs.com as well as GitHub.
- First release staged through npm trusted publishing.

## 0.1.0

First release.

- `baseload`: per-agent report of what loads before the first prompt and what loads on demand, for Claude Code, Codex, Cursor and GitHub Copilot, with the heaviest sections and priced findings.
- `baseload check`: exit 1 when an agent is over its budget or an error is found.
- `baseload diff`: what a change adds, compared with any git ref, with a per-change limit.
- `baseload init`: write `.baseload.json` from today's numbers, and optionally the workflow.
- GitHub Action with a pull request comment that updates in place.
- Claude Code plugin: a skill for trimming always-loaded context, and a PostToolUse hook that speaks up when an edit breaks the budget.
- MCP server (`baseload mcp`) with three read-only tools: `measure_context`, `diff_context`, `estimate_tokens`. Speaks the 2026-07-28 protocol and the older `initialize` handshake.
- Offline token estimator, within 2.1% (median) of `o200k_base` on files it was not fitted on.
