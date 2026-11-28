# Instructions to agents:

- respect the LICENSE
- use devdiary.md to log progress, anti-chronologically. YYYY-MM-DD, newer dates appear above.
- in the devdiary, to distinguish user and agent comments please specify your agent name with [agentname]:
- warn about secret(s) that might potentially leak and plan ahead with .env or similar .gitignore'd. Also make it easy to update secrets.
- don't forget to frequently commit and push.
<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
