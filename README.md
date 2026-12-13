# contextswitchtracker

Set goals, track progress, manage interruptions!

## Stack

- Next.js (App Router) + TypeScript + Tailwind
- Supabase (Postgres + Auth + RLS)

## Structure

- `src/app/` — routes (thin wrappers)
- `src/features/` — domain components, hooks, types (goals, timeline, interruptions)
- `src/components/` — shared UI (`ui/`) and layout chrome (`layout/`)
- `src/lib/` — Supabase clients and utilities
- `media/` — images/screenshots for `devdiary.md` (naming: `YYYY-MM-DD-short-desc.ext`)
- `supabase/migrations/` — database schema migrations

## Setup

1. Install dependencies: `npm install`
2. Copy env: `cp .env.example .env.local` and fill Supabase URL + anon key.
3. Apply migrations: `supabase db push` (requires linked project) or run SQL in `supabase/migrations/`.
4. Run dev server: `npm run dev`

## Supabase

- New project named `contextswitchtracker`.
- Auth: email/password.
- RLS enabled on all tables; data scoped to `auth.uid()`.

## Calendar & sharing (`/calendar`)

Everything for broadcasting your schedule lives on the **Calendar** page (nav → **Calendar**, or the **Share schedule** button in the nav / on the Dashboard / on Tasks).

### Send a schedule (one-off export, no secrets)
- Pick a range (Today, Tomorrow, Next 7 days, This/Next week, Custom) and sources (tasks, open tasks without date, events, interruptions).
- **Download .ics**: events as `VEVENT`, tasks as `VTODO`, attach to an e-mail or import anywhere.
- **Copy text**: plain text or Markdown grouped by day (`Mon 2026-12-14` / `09:00–09:30 …`), editable before copying.
- Notes are excluded unless **Notes** is ticked.
- The Dashboard's **Upcoming tasks** card copies the next 7 days in one click.

### Single-item export
- Timeline events and interruptions have **export .ics** buttons; tasks have **export .ics** (`VTODO`).

### Live subscribe link (calendar feed)
1. Ensure env vars are set in `.env.local` (do not commit): `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, and server-only `SUPABASE_SERVICE_ROLE_KEY`.
2. Apply migrations (`supabase db push`) so `calendar_feeds` exists.
3. Open **Calendar** → “Subscribe link”, click **Create subscribe link**, choose what to include.
4. **Copy URL** (Google Calendar → *Other calendars → From URL*) or **Copy webcal://** / **Open in calendar app** (Apple Calendar, Outlook, Thunderbird).

Feed behaviour (`/api/calendar/feed/[token]`):
- All times are UTC (`…Z`), so subscribers in any time zone see correct times.
- Window: events/interruptions and closed tasks from the last 30 days to the next 180 days; **open tasks are always included**. Override per URL with `?past=<days>&future=<days>` (max 365 / 730); the page has selectors for this.
- Tasks publish `DTSTART`/`DUE`/`SEQUENCE`/`STATUS`/`PRIORITY` as `VTODO`. Events are 30-minute blocks and interruptions 15-minute blocks until events get real durations (#5).
- `REFRESH-INTERVAL`/`X-PUBLISHED-TTL` suggest a 15-minute poll; `ETag` + `If-None-Match` return `304` when nothing changed. `DTSTAMP` comes from each row's `updated_at`, so output is stable between polls.
- If a query fails the feed returns `503` instead of a partial calendar (a partial feed would make calendar apps delete items).

Notes:
- The feed URL contains a secret token. Anyone with it can read the selected items **including notes**. Treat it like a password; do not commit it. Share it only with people who may see everything (privacy levels for sharing are tracked in #3).
- **Rotate token (revoke)** invalidates the old URL.

### Rate limiting (feed + data export)
`/api/calendar/feed/*` and `/api/export/*` are rate limited per 10 minutes: 120 requests per IP, 60 per token, and 20 unknown-token attempts per IP (then all requests from that IP get `429` + `Retry-After`). Logs show a short SHA-256 fingerprint of the token, never the token itself.
- Limits are **in-memory per server instance** (`src/lib/server/token-endpoint.ts`): on serverless hosting each warm instance counts separately and counters reset on cold start. Good enough against naive hammering/guessing; use a shared store (Redis/Upstash) or the host's firewall for hard limits.
- The client IP comes from `x-forwarded-for` / `x-real-ip`. Vercel sets these; if you self-host without a proxy that overwrites them, clients can spoof the IP (per-token limits still apply).

### External calendar subscriptions (import)
Use this to follow events from other calendars in CST.

1. Open **Calendar** → “External calendars (import/subscribe)”.
2. Add a calendar name and its ICS URL (private Google/Outlook ICS URLs are secrets; stored in your account, fetched server-side only).
3. Click **Refresh** to load upcoming events.
4. Use **Import as event** or **Import as task** to copy an item into CST.

Notes:
- Only `http/https` URLs are accepted; fetched server-side with timeout.
- Imported items are copied into CST (no live two-way sync in this slice).

## Data export (scripts / AI)

Two ways to get your data out, both read-only.

### JSON bundle for scripts and AI
`GET /api/export/<token>` returns one JSON document with your goals, events, interruptions, metrics, tasks, tags, `event_tags`, metric definitions, commitments, commitment history and commitment edits.

1. Run migrations (`supabase db push`) so `export_tokens` exists.
2. Open **Data** in the nav → **Create export token**.
3. Copy the URL (it contains a secret token) and feed it to a script/notebook/model.

Query parameters:
- `?days=90` — only time-based rows (events, interruptions, metrics, tasks, history) from the last N days; defaults to everything.
- `?datasets=events,metrics,tasks` — subset of the bundle.

Response shape: `{ schema: "cst.export.v1", generated_at, filters, counts, data: { <dataset>: [...] } }`. Rows are raw table rows with ISO-8601 (UTC) timestamps, so you can join them by id.

```bash
curl -s "http://localhost:3000/api/export/<token>?days=30&datasets=events,metrics" > cst.json
```

Treat the URL as a secret; it grants read access. **Rotate token** to revoke.

### Metrics → Excel / CSV
In **Timeline → Metrics**:
- **Export CSV (date, value)** — two columns (`date`, metric name) for the selected metric, one row per observation (`YYYY-MM-DD HH:MM`).
- **Export CSV (all metrics by day)** — one row per day, one column per metric; if you logged a metric more than once that day, the last value of the day is used.

Files are UTF-8 with a BOM so Excel opens them without mangling characters, and CSV quoting handles commas/newlines in names.

## Tasks (CalDAV / VTODO)

CST tasks are shaped like CalDAV tasks (RFC 5545 `VTODO` + RFC 4791 collections):

| CST | VTODO / CalDAV |
|---|---|
| `uid` | `UID` (stable, unique per user) |
| `title` | `SUMMARY` |
| `notes` | `DESCRIPTION` |
| `due_at` | `DUE` (UTC) |
| `priority` (0–9) | `PRIORITY` (0 = undefined, 1 = highest) |
| `status` | `STATUS` (`NEEDS-ACTION`, `IN-PROCESS`, `COMPLETED`, `CANCELLED`) |
| `completed_at` / `percent_complete` | `COMPLETED` / `PERCENT-COMPLETE` |
| `list_id` (`task_lists`) | collection / `CATEGORIES` |
| `parent_id` | `RELATED-TO;RELTYPE=PARENT` (subtasks) |
| `sequence` | `SEQUENCE` |

- **Export**: per-task `export .ics` and **Export visible (.ics)** emit real `VTODO` components (not `VEVENT`), importable by Nextcloud Tasks, Vikunja, Tasks.org, Thunderbird, etc.
- **Import**: **Import tasks (.ics / VTODO)** accepts a file or pasted iCalendar; existing `UID`s are skipped, so re-import is idempotent, and `RELATED-TO` parents are linked after insert.
- **Feed**: the calendar feed (`/api/calendar/feed/[token]`) publishes tasks as `VTODO` with their UID/status/priority/start/due date (all open tasks, plus tasks closed within the feed window).
- Nested `task_lists` are not deleted with a list; tasks fall back to "no list" (`ON DELETE SET NULL`).

Apply the migration (`supabase db push`, `20261210190000_tasks_caldav.sql`) — it backfills UIDs/status for existing tasks.

## Secrets

Never commit `.env*`. Only `.env.example` is tracked.
