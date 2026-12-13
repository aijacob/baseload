# What baseload counts, agent by agent

baseload reads your repository and works out, for each agent, which files are in the context window before you type anything ("always") and which arrive later ("on demand"). This page lists every rule it applies and where the rule comes from. If a tool changes how it loads files, this is the page to correct, along with the matching file in `src/agents/`.

Rules were checked against each vendor's documentation in December 2026.

## Claude Code

Source: Claude Code docs, [memory](https://code.claude.com/docs/en/memory), [skills](https://code.claude.com/docs/en/skills) and [subagents](https://code.claude.com/docs/en/sub-agents).

| File | When it loads |
| :- | :- |
| `CLAUDE.md`, `.claude/CLAUDE.md`, `CLAUDE.local.md` in the start directory and every directory above it | Always |
| `AGENTS.md`, `.claude/AGENTS.md` in those directories | Always, but only when none of the three CLAUDE.md files exist there or above |
| Files pulled in with `@path`, up to four imports deep | With the file that imports them |
| `.claude/rules/**/*.md` without `paths:` frontmatter | Always |
| `.claude/rules/**/*.md` with `paths:` | On demand, with matching files |
| Skills in `.claude/skills/*/SKILL.md`, commands in `.claude/commands/` | One line (name and description) always, the body on demand |
| Skills with `disable-model-invocation: true` | Nothing always, the body when you run it |
| Subagents in `.claude/agents/` | The description always, the prompt only inside the subagent |
| `CLAUDE.md` in a subdirectory below the start directory | On demand, once Claude touches a file there |
| `.claude/rules/` in a subdirectory | On demand |

Details that change the count:

- `@path` inside a code span or a fenced block is not an import.
- Block-level HTML comments are stripped from instruction files before they reach the model, so they are not counted. Comments inside code blocks are.
- A skill or command description (with `when_to_use`) is cut at 1,536 characters in the listing.
- A file reached twice, through two imports or through a symlink, is counted once.
- Rule frontmatter is not counted.

Not counted for Claude Code: the system prompt, built-in tool definitions, MCP tool definitions (baseload tells you how many servers `.mcp.json` declares), auto memory, managed policy files, and skills from installed plugins. Your own `~/.claude/CLAUDE.md`, rules, skills and subagents are counted with `--user`.

## Codex

Source: OpenAI, [Custom instructions with AGENTS.md](https://developers.openai.com/codex/guides/agents-md).

| File | When it loads |
| :- | :- |
| `AGENTS.override.md`, else `AGENTS.md`, in each directory from the project root down to the start directory | Always |
| `AGENTS.md` in directories below the start directory | Only when Codex is started there |
| `~/.codex/AGENTS.override.md`, else `~/.codex/AGENTS.md` | Always, counted with `--user` |

Codex takes at most one file per directory and skips empty files. It stops adding files once the combined size reaches `project_doc_max_bytes`, 32 KiB by default. baseload reports an error when your chain is over that size, because the guidance after the cut never reaches the model.

Fallback file names set with `project_doc_fallback_filenames` are not read. List them under `custom` in `.baseload.json` if you use them.

## Cursor

Rule files in `.cursor/rules` are classified by their frontmatter.

| Frontmatter | When it loads |
| :- | :- |
| `alwaysApply: true` | Always |
| `globs` set | On demand, when a matching file is in context |
| `description` only | The description always, the rule on demand |
| None of these | On demand, when you @-mention it |

Also counted: a root `AGENTS.md` (always), nested `AGENTS.md` files (on demand) and the legacy `.cursorrules` file (always).

Two assumptions, stated plainly: a rule file with no frontmatter at all is counted as on demand, and rules in a nested `.cursor/rules` folder are counted as on demand for that folder.

Not counted: user rules and team rules, which live in the Cursor app and not in the repository.

## GitHub Copilot

Source: GitHub Docs, [Adding repository custom instructions](https://docs.github.com/en/copilot/how-tos/configure-custom-instructions/add-repository-instructions) and [Support for different types of custom instructions](https://docs.github.com/en/copilot/reference/custom-instructions-support).

| File | When it loads |
| :- | :- |
| `.github/copilot-instructions.md` | Always |
| `.github/instructions/**/*.instructions.md` with `applyTo: "**"` or `"**/*"` | Always |
| Other `.instructions.md` files | On demand, for files matching `applyTo` |
| Root `AGENTS.md` | Always |
| Nested `AGENTS.md` | On demand, the nearest one wins |
| Root `CLAUDE.md`, else `GEMINI.md`, when there is no `AGENTS.md` | Always |

Which Copilot surface reads which file differs (chat, cloud agent, code review, CLI). baseload counts the union, which is the most any one surface loads from the repository.

Not counted: personal and organization instructions set outside the repository.

## Other tools

For a tool without a built-in model, list its files yourself:

```json
{
  "custom": {
    "gemini": { "label": "Gemini CLI", "always": ["GEMINI.md"], "onDemand": ["**/GEMINI.md"] }
  }
}
```

## The start directory

Claude Code and Codex load instructions from the directory you start them in and from its ancestors. baseload assumes the agent starts where you run `baseload`. Inside a git repository it treats the repository root as the top of that chain. Use `--from <dir>` to model a session started somewhere else, for example `baseload --from packages/api` in a monorepo.

## Directories that are skipped

`.git`, `node_modules`, `dist`, `build`, `out`, `target`, `vendor`, `.venv`, `venv`, `coverage`, `.next`, `.nuxt`, `.turbo`, `.cache` and a few more like them. Add your own with `ignore` in `.baseload.json`, which is useful for fixtures and templates that look like instruction files but are not.
