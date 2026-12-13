# Contributing

Thanks for helping keep agent context lean.

## Ground rules

- Zero runtime dependencies. Plain JavaScript, ESM, Node 20 or newer.
- Works on Windows, macOS and Linux. No shell scripts. Use `node:path`, keep project paths as forward slashes, handle CRLF.
- Every load rule needs a source. If you change how an agent's files are counted, link the vendor documentation in `docs/LOAD-MODEL.md` and in the comment at the top of the file in `src/agents/`.
- The hook must never break a Claude Code session: no blocking, exit 0 always.
- Terminal output stays plain ASCII.
- No em dashes in docs or messages.

## Setup

```bash
git clone https://github.com/aijacob/baseload.git
cd baseload
npm test
```

There is nothing to install. Tests use `node:test`.

## Reporting a wrong count

The most useful issue names the agent, the file, and what you expected ("Cursor loads this rule always, baseload says on demand"), with a link to the documentation that says so. Even better, a pull request that adds the case to `test/agents.test.js` or `test/claude-code.test.js`. Those tests build a project in memory, so a new case is a few lines.

To see how baseload classified every file:

```bash
node bin/baseload.js --all
node bin/baseload.js --json
```

## Adding an agent

Add `src/agents/<id>.js` exporting `id`, `label`, `detect(files)` and `scan(ctx)`, register it in `src/scan.js` and `src/config.js`, document its rules in `docs/LOAD-MODEL.md`, and cover each rule with a test. Until then, the `custom` setting covers tools without a built-in model.

## Checking the estimator

```bash
npm install --no-save gpt-tokenizer
node scripts/estimator-check.mjs path/to/a/folder/of/instruction/files
```

Change the weights in `src/tokens.js` only with before and after numbers from this script on files that were not used for fitting.

## Exercising the hook by hand

```bash
node -e "process.stdout.write(JSON.stringify({hook_event_name:'PostToolUse',tool_name:'Edit',cwd:process.cwd(),tool_input:{file_path:'CLAUDE.md'}}))" | node hooks/post-edit.mjs
```

## Pull requests

- Keep changes focused and covered by tests.
- Run `npm test` on your platform before opening the PR. CI runs Ubuntu, Windows and macOS on Node 20 and 22.
- This repository measures its own pull requests with its own Action.

## Releasing

1. Bump `version` in `package.json`, `server.json` (both places) and `.claude-plugin/plugin.json`, add a `CHANGELOG.md` entry, and merge through a pull request.
2. Publish a GitHub release tagged `vX.Y.Z`. The release workflow runs the tests and stages the version on npm through trusted publishing.
3. Approve the staged version with 2FA: `npm stage list`, then `npm stage approve <id>`, or the Staged Packages page on npmjs.com.
4. Run the release workflow again (Actions, release, Run workflow). It sees the version on npm and publishes it to the MCP Registry.
