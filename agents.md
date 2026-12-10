# Instructions to agents:

- respect the LICENSE
- use devdiary.md to log progress, anti-chronologically. Format: YYYY-MM-DD HH:MM TZ (e.g. 2026-11-29 14:32 CET), newer entries appear above. Add a time stamp + time zone.
- in the devdiary, to distinguish user and agent comments please specify your agent name with [agentname]: Before signing, check your actual agent name/identity (do not guess or copy another agent's name). Use that exact name consistently.
  - also remember to add prompts from `Ahmet:` to avoid losing context in the devdiary.
- warn about secret(s) that might potentially leak and plan ahead with .env or similar .gitignore'd. Also make it easy to update secrets.
- don't forget to frequently commit and push.

## Repo layout (for agents)
- `media/` holds images/screenshots referenced from `devdiary.md` (naming: `YYYY-MM-DD-short-desc.ext`).
- `src/features/<domain>/` contains components, hooks, and types for each domain (goals, timeline, interruptions).
- `src/components/ui/` holds shared UI primitives; `src/components/layout/` holds chrome (Nav).
- `src/lib/utils/date.ts` holds date helpers; reuse instead of redefining `today()`.
- Devdiary entries are anti-chronological in `devdiary.md`; tag comments with your agent name in brackets.
<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
