<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/aijacob/baseload/main/assets/logo-wordmark-dark.svg">
    <img src="https://raw.githubusercontent.com/aijacob/baseload/main/assets/logo-wordmark-light.svg" alt="baseload" width="380">
  </picture>
</p>

<p align="center"><b>Know what every agent session costs before you type a word.</b></p>

<p align="center">
  <a href="https://www.npmjs.com/package/@aijacob/baseload"><img src="https://img.shields.io/npm/v/@aijacob/baseload.svg?color=F5A524&labelColor=0F1115" alt="npm version"></a>
  <a href="https://github.com/aijacob/baseload/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/aijacob/baseload/ci.yml?branch=main&label=CI&labelColor=0F1115" alt="CI"></a>
  <a href="https://github.com/marketplace/actions/baseload-agent-context-budget"><img src="https://img.shields.io/badge/Marketplace-baseload-F5A524?logo=github&labelColor=0F1115" alt="GitHub Marketplace"></a>
  <a href="#mcp-server"><img src="https://img.shields.io/badge/MCP-server-F3EEE3?labelColor=0F1115" alt="MCP server"></a>
  <a href="https://github.com/aijacob/baseload/blob/main/LICENSE"><img src="https://img.shields.io/badge/license-MIT-F3EEE3?labelColor=0F1115" alt="License: MIT"></a>
  <img src="https://img.shields.io/badge/dependencies-0-F3EEE3?labelColor=0F1115" alt="Zero dependencies">
</p>

<p align="center">
  <a href="#install">Install</a> &middot;
  <a href="#what-it-measures">What it measures</a> &middot;
  <a href="#budgets">Budgets</a> &middot;
  <a href="#github-action">GitHub Action</a> &middot;
  <a href="#claude-code-plugin">Claude Code plugin</a> &middot;
  <a href="#mcp-server">MCP server</a> &middot;
  <a href="#faq">FAQ</a>
</p>

## Why

Your coding agent reads your instruction files before it reads your prompt: `CLAUDE.md`, `AGENTS.md`, rules, the description of every skill. These files grow one helpful line at a time, nobody sees the total, and every session by every person on the team pays it.

baseload measures that total for Claude Code, Codex, Cursor and GitHub Copilot, shows which sections weigh the most, and fails the pull request that pushes it over budget. It is a CLI, a GitHub Action, a Claude Code plugin with a skill, and an MCP server, with no dependencies.

<p align="center">
  <img src="https://raw.githubusercontent.com/aijacob/baseload/main/assets/report.png" alt="baseload report: tokens always loaded and loaded on demand for each agent, the files behind the number, the heaviest sections and the findings" width="100%">
</p>

## Install

| You want | Run | What you get |
| :- | :- | :- |
| A first look | `npx @aijacob/baseload` | The report above, for the project you are in |
| A budget | `npx @aijacob/baseload init --workflow` | `.baseload.json` set from today's numbers, and a workflow that enforces it on pull requests |
| **Claude Code** plugin | `claude plugin marketplace add aijacob/baseload && claude plugin install baseload@aijacob-baseload` | The trimming skill, and a hook that tells Claude when an edit breaks the budget |
| The skill in this repo only | `npx @aijacob/baseload init --skill` | `.claude/skills/baseload/SKILL.md`, committed with the repo |
| **MCP server** (any agent) | `claude mcp add baseload -- npx -y @aijacob/baseload mcp` | Three read-only tools your agent can call. [Details](#mcp-server) |

- Requires Node 20 or newer. No dependencies.
- baseload only reads your instruction files. `init` writes its own settings file and nothing else.
- Nothing leaves your machine. There are no network calls in the CLI, the MCP server or the hook.

## What it measures

Each agent loads some files at the start of every session and others only when they become relevant. baseload sorts every instruction file in the repository into one of those two columns, per agent, and counts the tokens.

| Agent | Always loaded | Loaded on demand |
| :- | :- | :- |
| **Claude Code** | `CLAUDE.md` here and above, everything they `@import`, rules without `paths`, one description line per skill, command and subagent | `CLAUDE.md` in subdirectories, rules with `paths`, skill bodies, subagent prompts |
| **Codex** | `AGENTS.md` from the repository root down to where Codex starts | `AGENTS.md` further down |
| **Cursor** | Rules with `alwaysApply: true`, rule descriptions, root `AGENTS.md`, `.cursorrules` | Rules with `globs`, rules the agent pulls in, manual rules |
| **GitHub Copilot** | `.github/copilot-instructions.md`, instruction files that apply to `**`, root `AGENTS.md` | Path-specific `.instructions.md` files, nested `AGENTS.md` |

The model follows each vendor's documentation, down to the details that change the count: Claude Code stops following imports after four hops and strips block HTML comments, ignores `AGENTS.md` when a `CLAUDE.md` exists, and cuts skill descriptions at 1,536 characters. Codex stops reading at 32 KiB. Every rule and its source is listed in [docs/LOAD-MODEL.md](https://github.com/aijacob/baseload/blob/main/docs/LOAD-MODEL.md).

For a tool without a built-in model, list its files under [`custom`](#budgets).

### What real repositories load

Measured on 13 December 2026 with `baseload --ref HEAD`, repository files only.

| Repository | Agent | Always loaded | On demand |
| :- | :- | -: | -: |
| vercel/next.js `8d7b6a4` | Codex | 7,164 | 4,087 |
| langchain-ai/langchain `628c4a8` | Codex | 4,847 | 0 |
| sst/opencode `e388cf4` | Codex | 4,413 | 30,997 |
| vercel/ai `2c6308e` | Claude Code | 3,695 | 1,261 |
| microsoft/vscode `95eb928` | GitHub Copilot | 3,462 | 110,555 |
| supabase/supabase `6cf74b7` | GitHub Copilot | 2,912 | 3,829 |
| cline/cline `e75f316` | Claude Code | 2,041 | 22,216 |

VS Code keeps more than 110,000 tokens of instructions in the repository and loads about 3,500 of them up front. The rest is path-specific and arrives when a matching file is open. That split is what a budget protects.

## Findings

Findings are ordered by what they cost, and each one that can be priced says how many always-loaded tokens it accounts for.

| Finding | Level | Meaning |
| :- | :- | :- |
| `broken-import` | error | An `@path` in a Claude Code file points nowhere, so nothing is imported |
| `import-depth` | error | A file sits more than four imports deep and is not loaded |
| `codex-limit` | error | The `AGENTS.md` chain is over 32 KiB, so Codex stops reading partway |
| `duplicate` | warn | The same block is loaded twice, in one file or across two |
| `long-file` | warn | A `CLAUDE.md` over 200 lines, or an always-applied Cursor rule over 500 |
| `listing-truncated` | warn | A skill description over 1,536 characters, cut in the listing |
| `unread-file` | info | An `AGENTS.md` that Claude Code skips because a `CLAUDE.md` exists |
| `shadowed-file` | info | An `AGENTS.md` that Codex skips because `AGENTS.override.md` sits next to it |
| `external-import` | info | An import that points outside the project and is not counted |

baseload is not a style linter. It does not judge wording. See [how it differs](#how-it-differs-from-instruction-file-linters).

## Budgets

`baseload init` writes `.baseload.json` with a budget per agent, set to today's size plus ten percent:

```json
{
  "$schema": "https://raw.githubusercontent.com/aijacob/baseload/main/schema/baseload.schema.json",
  "budget": { "claude-code": 4000, "codex": 3000 },
  "maxIncrease": 500
}
```

| Key | Default | Meaning |
| :- | :- | :- |
| `budget` | none | Most tokens an agent may load before the first prompt. A number applies to every agent, an object sets one per agent id (`"*"` is the fallback) |
| `maxIncrease` | none | Most always-loaded tokens one change may add for any agent. Used by `baseload diff` and the Action |
| `agents` | detected | Report on these only: `claude-code`, `codex`, `cursor`, `copilot`, or a custom id |
| `ignore` | `[]` | Globs to leave out, for example fixtures and templates that look like instruction files |
| `tokenScale` | `1` | Multiply every estimate, to match a model whose tokenizer counts higher or lower |
| `custom` | none | Agents without a built-in model: `{ "gemini": { "label": "Gemini CLI", "always": ["GEMINI.md"], "onDemand": ["**/GEMINI.md"] } }` |

A settings file that is not valid JSON stops the run with exit code 2. A gate that ignores its own settings would pass things it should stop.

## CLI

```text
baseload [dir]              what each agent loads at the start of a session
baseload check [dir]        exit 1 when over budget or when an error is found
baseload diff [base-ref]    what your changes add, compared with a git ref
baseload init [dir]         write .baseload.json with budgets from today's numbers
baseload mcp                MCP server on stdio

--agent <id>        only this agent (repeatable)
--from <dir>        directory the agent starts in (default: where you run baseload)
--ref <git-ref>     read files from a git ref instead of the working tree
--user              include your own ~/.claude and ~/.codex files
--budget <tokens>   one budget for every agent, overrides .baseload.json
--max-increase <n>  diff: fail when an agent grows by more than n tokens
--all               list every file, including the ones loaded on demand
--json | --md       machine-readable or Markdown output
```

Without `[dir]`, the project is the git repository you are in and the agent is assumed to start in the current directory. With `[dir]`, that directory is the project root.

Exit codes: `0` fine, `1` over budget or an error found (`check` and `diff`), `2` bad usage or settings.

See what a branch adds before you open the pull request:

```text
$ baseload diff origin/main

  Agent        Before  After  Change
  Claude Code     671    848    +177
  Codex            76     76       0

  Claude Code
       +151  CLAUDE.md             changed
        +26  .claude/rules/api.md  added

  over budget  Claude Code: 848 tokens always loaded, budget 800
```

In a monorepo, model a session started inside a package:

```bash
baseload --from packages/api
```

## GitHub Action

Comments on each pull request with what it adds, keeps that one comment up to date, and fails the check when a budget or the per-change limit is broken.

```yaml
# .github/workflows/baseload.yml
name: baseload
on:
  pull_request:
permissions:
  contents: read
  pull-requests: write
jobs:
  baseload:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
      - uses: aijacob/baseload@v0.1.1
```

The comment, on a pull request that adds a release procedure to `CLAUDE.md`:

<p align="center">
  <img src="https://raw.githubusercontent.com/aijacob/baseload/main/assets/pr-comment.png" alt="baseload pull request comment: Claude Code grew from 671 to 848 always-loaded tokens, 48 over its budget of 800, because CLAUDE.md grew by 151 and a new rule added 26; the baseload check fails" width="100%">
</p>

| Input | Default | Meaning |
| :- | :- | :- |
| `budget` | from `.baseload.json` | One budget for every agent |
| `max-increase` | from `.baseload.json` | Most tokens a pull request may add for any agent |
| `comment` | `on-change` | `on-change` comments when the numbers move or the check fails, `always` every time, `never` writes only the job summary |
| `mode` | `strict` | `strict` fails the check, `warn` only reports |
| `working-directory` | `.` | Directory to measure |
| `github-token` | `github.token` | Used only to post the comment |

Outputs: `ok` and `tokens`, a JSON object of always-loaded tokens per agent. The comment shows every error, and only the warnings the pull request introduced. Pull requests from forks get a read-only token, so there the numbers go to the job summary and the comment is skipped with a warning.

## Claude Code plugin

The plugin adds two things.

**A skill** (`skills/baseload/SKILL.md`) that tells Claude how to get the number down without losing instructions that matter: measure first, fix errors, then cut in a fixed order from safest to riskiest (duplicates, rules a linter already enforces, facts readable from the repository, procedures, area-specific notes), with a table of where on-demand content goes in each agent.

**A hook** that runs after Claude edits an instruction file. It stays silent unless there is something to act on:

| After the edit | The hook |
| :- | :- |
| An agent is over its budget | Tells Claude the number, the budget and how far over |
| Edits since the last commit add more than `maxIncrease` (400 without a setting) | Tells Claude how much the session has added |
| The edited file has an error or warning | Passes the finding on |
| Anything else | Says nothing |

It never blocks the edit and it exits 0 whatever happens, so it cannot break a session. Set `BASELOAD_HOOK=off` to silence it.

The plugin itself costs about 56 tokens per session: one skill description.

## MCP server

`baseload mcp` runs an MCP server on stdio, so any agent that speaks MCP can measure its own context. It has three read-only tools:

| Tool | What it returns |
| :- | :- |
| `measure_context` | Always-loaded and on-demand tokens per agent, the files behind them, the heaviest sections, findings and budget status |
| `diff_context` | What your changes add per agent, compared with a git ref (the default branch unless you name one) |
| `estimate_tokens` | The estimate for a piece of text, before you add it to an instruction file |

Claude Code:

```bash
claude mcp add baseload -- npx -y @aijacob/baseload mcp
```

Codex, Cursor and other clients take the same command in their MCP settings:

```json
{
  "mcpServers": {
    "baseload": { "command": "npx", "args": ["-y", "@aijacob/baseload", "mcp"] }
  }
}
```

The server speaks both the current protocol (2026-07-28, no handshake) and the older `initialize` handshake. It reads files and makes no network calls.

**It is opt-in, on purpose.** An MCP server's tool definitions are loaded in every session, and these three cost about 400 tokens. The plugin does not turn it on. If you only use Claude Code, the plugin's skill and the CLI cover the same ground for about 56 tokens. The server is listed in the [MCP Registry](https://registry.modelcontextprotocol.io) as `io.github.aijacob/baseload`.

## How tokens are estimated

Offline, with a small model fitted against a real tokenizer on real instruction files. On 282 files from nine repositories it was never fitted on, the median error is 2.1%, the 90th percentile 5.5% and the worst file 12.3%. Dividing characters by four scores 11.4%, 25.2% and 36.8% on the same files.

The reference is an OpenAI tokenizer (`o200k_base`). Claude and other models split text differently, so treat absolute numbers as approximate and set `tokenScale` if you know the ratio for your model. Budgets and diffs compare one estimate with another made the same way, so they hold either way. Method, numbers and the script to rerun them: [docs/ESTIMATOR.md](https://github.com/aijacob/baseload/blob/main/docs/ESTIMATOR.md).

## What it does not count

Things that are in the context window at the start of a session but are not files in your repository: the agent's system prompt, built-in tool definitions, MCP tool definitions (baseload tells you how many servers `.mcp.json` declares), auto memory, organization policy, and plugins installed on your machine. Your own `~/.claude` and `~/.codex` files are counted when you pass `--user`.

Inside a Claude Code session, `/context` shows the live total for that session. baseload covers the part your repository controls, for every agent, and it runs in CI.

## How it differs from instruction file linters

Linters such as ctxlint, agnix and AgentLint review instruction files for quality: structure, stale references, risky settings, wording. baseload answers a narrower question. How many tokens does each agent load before the first prompt, what did this pull request add to that, and is it within budget. It works like a bundle size check and sits comfortably next to a linter.

## FAQ

**Is the number exact?** No. It is an estimate, within a few percent of a real tokenizer on most files. What baseload guarantees is consistency: the same text always gets the same number, so growth shows up as growth.

**Does a smaller number make the agent better?** Smaller always-loaded files leave more of the context window for the work, and Claude Code's own documentation says longer `CLAUDE.md` files are followed less reliably. baseload does not measure quality of results. It makes the cost visible so the trade is a decision and not an accident.

**Why does the report list an agent I do not use?** Agents are reported when their own files exist in the repository. Narrow it with `--agent`, or `"agents"` in `.baseload.json`.

**It counts a fixture or template as an instruction file.** Add the folder to `"ignore"`.

**We use AGENTS.md for everything.** Then Codex, Cursor and Copilot load the same file, and Claude Code loads it as long as there is no `CLAUDE.md`. Ask for the agents you care about with `--agent`.

**Monorepos.** Agents load instructions from the directory they start in and from its ancestors. Run `baseload --from packages/api` to model a session started there.

**Does it work on Windows?** Yes. CI runs Windows, macOS and Linux on Node 20 and 22.

**Does it send my files anywhere?** No. Reports contain paths, counts and headings, never file contents. The only network call in the project is the Action posting its own pull request comment.

**Why is the mark a chart?** In a power grid, the base load is the demand that never goes away, the floor everything else sits on. The amber block is that floor in your agent's context window. The line above it is the work.

## Contributing

Issues and pull requests are welcome, especially corrections to the load model with a link to the documentation that says so. See [CONTRIBUTING.md](https://github.com/aijacob/baseload/blob/main/CONTRIBUTING.md). Security reports: [SECURITY.md](https://github.com/aijacob/baseload/blob/main/SECURITY.md).

## License

[MIT](https://github.com/aijacob/baseload/blob/main/LICENSE) &copy; 2026 Athul Iyju Jacob
