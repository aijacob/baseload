# Acme Shop

<!-- Maintainer note: keep this file short. This comment costs nothing in Claude Code. -->

Monorepo for the Acme storefront. The API lives in `packages/api`, the web app in `packages/web`.

@docs/conventions.md
@docs/missing-guide.md

## Commands

Run `pnpm install` once, then `pnpm dev` to start everything. Use `pnpm test` before every commit and `pnpm lint --fix` before you push.

```bash
# `@docs/not-an-import.md` inside a fence is not an import
pnpm test --filter api
```

## Style

Always use TypeScript strict mode. Never use default exports. Prefer named functions over arrow functions at module level, and keep every module under three hundred lines so reviews stay quick.

Mention `@docs/also-not-an-import.md` in a code span and it stays literal. Email ops@acme.test or ping @maria for access, and install @acme/ui when you need components.
