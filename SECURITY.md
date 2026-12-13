# Security policy

## Supported versions

The latest released version receives fixes.

## Reporting a vulnerability

Please report security issues privately through GitHub's [private vulnerability reporting](https://github.com/aijacob/baseload/security/advisories/new) for this repository. Do not open a public issue.

Include what you found, how to reproduce it, and the impact you expect. You will get an acknowledgement within 7 days.

## Scope and design

- baseload only reads. The one command that writes is `baseload init`, which creates `.baseload.json` and, when asked, a workflow file. It never edits your instruction files.
- The CLI, the MCP server and the Claude Code hook make no network calls. They read files in the project, and `git` objects when you compare against a ref. With `--user` the CLI also reads `~/.claude` and `~/.codex`.
- The GitHub Action makes one kind of network call: it posts or updates its own pull request comment through the GitHub API, with the token you pass it. It may run `git fetch` for the base commit. Set `comment: never` to stop the API calls.
- Reports contain file paths, token counts and section headings. They never contain file contents. JSON output follows the same rule.
- git is started with an argument list, never through a shell, so a ref or path cannot inject a command.
- The hook never blocks a tool call and exits 0 whatever happens.
- The MCP server's tools are read-only. They take a project path from the client and read instruction files under it, the same files the CLI reads.
- Releases are published from GitHub Actions with npm trusted publishing and GitHub OIDC for the MCP Registry. No long-lived tokens are stored in the repository.
