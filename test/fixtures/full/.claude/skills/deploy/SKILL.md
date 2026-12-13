---
name: deploy
description: Deploy the storefront to staging or production. Use when asked to ship, release or roll back.
---

# Deploy

1. Run the full test suite.
2. Build with `pnpm build`.
3. Push the image and run the migration job.
4. Watch the dashboard for ten minutes and roll back on any error spike.
