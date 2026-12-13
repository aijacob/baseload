# Agents guide

This repository is a pnpm monorepo. Run `pnpm test` before every commit and `pnpm lint --fix` before you push. Never commit directly to main, always open a pull request.

Always use TypeScript strict mode. Never use default exports. Prefer named functions over arrow functions at module level, and keep every module under three hundred lines so reviews stay quick.
