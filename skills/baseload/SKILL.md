---
name: baseload
description: Measure and trim what coding agents load before the first prompt (CLAUDE.md, AGENTS.md, rules, skill descriptions). Use when asked to shrink, audit or budget agent context, when baseload reports over budget, or before adding a lot to an always-loaded instruction file.
---

# baseload

Every line in an always-loaded instruction file is paid for at the start of every session, by everyone on the team, before any work happens. Your job is to bring that number down without losing an instruction that matters.

## 1. Measure before you touch anything

```bash
npx @aijacob/baseload --json
```

Read these fields:

- `agents[].always`: tokens that agent loads before the first prompt. This is the number to reduce.
- `agents[].entries` with `"load": "always"`: which files make up that number, and `reason` says why each one loads.
- `sections`: the heaviest sections in always-loaded files. Start here.
- `findings`: errors first, each priced in tokens where it can be.
- `budget.rows`: the budget per agent from `.baseload.json`, and how far over it is.

Do not judge size by eye, and do not claim a saving you have not measured.

## 2. Fix errors first

- `broken-import`: an `@path` in CLAUDE.md that points nowhere. Fix the path, or put it in backticks if it was never meant as an import.
- `import-depth`: a file more than four imports deep is not loaded. Import it from closer to CLAUDE.md.
- `codex-limit`: the AGENTS.md chain is over 32 KiB, so Codex stops reading partway. This one has to shrink.

## 3. Cut in this order

Work from the safest cut to the riskiest. Stop when the budget holds.

1. **Duplicates** (`duplicate` findings). Keep one copy.
2. **Rules a tool already enforces.** If the repository has a formatter, linter or type checker config that covers a rule, the prose version is paid for twice. Check the config exists, then replace the prose with one line naming the command.
3. **Facts the agent can read from the repository.** File-by-file tours, dependency lists and directory trees go stale and cost tokens. Replace each with one line saying where to look.
4. **Procedures.** Multi-step how-tos (release, deploy, migrate) that most sessions never need. Move them on demand, see the table below.
5. **Notes about one part of the codebase.** Move them next to that part, see the table below.
6. **Stale content.** Before deleting a line as stale, prove it: the file, script or command it names must be gone (`ls`, `grep`, `git log`).

## 4. Where on-demand content goes

| Agent | Procedures | Notes about one area |
| :- | :- | :- |
| Claude Code | `.claude/skills/<name>/SKILL.md` with a one-sentence `description` | `.claude/rules/<topic>.md` with `paths:` frontmatter, or a `CLAUDE.md` inside that directory |
| Codex | A doc that the root `AGENTS.md` names in one line | `AGENTS.md` inside that directory (read only when Codex starts there) |
| Cursor | `.cursor/rules/<name>.mdc` with a `description` and `alwaysApply: false` | `.cursor/rules/<name>.mdc` with `globs` |
| Copilot | A doc that `copilot-instructions.md` names in one line | `.github/instructions/<name>.instructions.md` with `applyTo` |

Three traps:

- In Claude Code an `@import` saves nothing. Imported files load together with the file that imports them.
- A skill, command or subagent still costs its description in every session. Keep descriptions to one or two sentences, with the trigger words first.
- A Claude Code rule without `paths:` loads at launch. A Cursor rule with `alwaysApply: true` loads in every request.

## 5. What stays always loaded

- The commands to build, test and lint.
- Hard rules where one miss is expensive: never push to main, never touch production data, never edit generated files.
- Facts the agent cannot discover from the code.
- Anything the user says must stay.

Do not reword instructions that stay. Do not squeeze prose into shorthand that changes what it means. Move content, do not delete it, unless it is a duplicate or proven stale. Ask before deleting anything else.

## 6. Verify and report

Run the measurement again, then `npx @aijacob/baseload check`. Report:

- before and after `always` tokens for each agent,
- what moved, and where it went,
- anything you left alone and why.

If the project has no `.baseload.json` and the user wants a gate, run `npx @aijacob/baseload init`.

## 7. When you add instructions

Before writing into an always-loaded file, ask whether every session needs it. If not, use the on-demand location from the table. After the edit, `npx @aijacob/baseload diff` shows what it added.
