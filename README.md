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

## Calendar (export / feed)

### Single-item export (no secrets)
- Timeline events and interruptions have **export .ics** buttons.
- Tasks have **export .ics** (all-day).
- Downloads a `.ics` file you can import into Apple/Google/Outlook calendar.

### Personal calendar feed (subscribe URL)
Use this to subscribe to CST from a calendar app.

1. Ensure env vars are set in `.env.local` (do not commit): `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, and server-only `SUPABASE_SERVICE_ROLE_KEY`.
2. Apply migrations (`supabase db push`) so `calendar_feeds` exists.
3. Run the app and open **Tasks** → “Calendar feed (subscribe)”.
4. Click **Create calendar feed**, choose what to include (events/tasks/interruptions), then **Copy URL**.
5. In your calendar app, add a new calendar subscription from that URL.

Notes:
- The feed URL contains a secret token. Treat it like a password; do not share or commit it.
- Use **Rotate token** to revoke old URLs.
- The feed endpoint is `/api/calendar/feed/[token]` and returns read-only ICS.

### External calendar subscriptions (import)
Use this to follow events from other calendars in CST.

1. Open **Timeline** → “External calendars (import/subscribe)”.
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
- **Feed**: the calendar feed (`/api/calendar/feed/[token]`) now publishes tasks as `VTODO` with their UID/status/priority/due date.
- Nested `task_lists` are not deleted with a list; tasks fall back to "no list" (`ON DELETE SET NULL`).

Apply the migration (`supabase db push`, `20261210190000_tasks_caldav.sql`) — it backfills UIDs/status for existing tasks.

## Secrets

Never commit `.env*`. Only `.env.example` is tracked.
