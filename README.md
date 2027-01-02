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
- `docs/` — [architecture & functionality flowcharts](docs/ARCHITECTURE.md) and [telemetry](docs/TELEMETRY.md) (optional, opt-in)
- `media/` — images/screenshots for `devdiary.md` (naming: `YYYY-MM-DD-short-desc.ext`)
- `supabase/migrations/` — database schema migrations

## Docs

- [docs/USER_GUIDES.md](docs/USER_GUIDES.md) — click-by-click guides (calendar entries/conversions/outcomes; exporting just today's or tomorrow's events & tasks; linking tasks and daily goals; day load & clutter management; task dependencies; also in the app at **Guide** `/guide`).
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — functionality reference with Mermaid flowcharts (routes, auth, data model, sharing/privacy, feeds, tasks/VTODO, external calendars, exports).
- [docs/ATTACHMENTS.md](docs/ATTACHMENTS.md) — photo/PDF attachments on tasks, events and goals: private Supabase Storage bucket + owner RLS + short-lived signed URLs, ZIP archive export with EXIF/GPS toggle, token-gated share-link attachments; migrations `20261220020000_attachments.sql` + `20261220030000_share_attachments.sql` applied, live 2026-12-20.
- [docs/TELEMETRY.md](docs/TELEMETRY.md) — optional, privacy-first feature-usage telemetry: off by default, opt in on the Data page; show hot/warm/languishing features at `/usage`. Stores only feature names, local dates and counts, owner-only via RLS; no content, tokens, IPs or third-party scripts. Migration `20261219150000_telemetry.sql` is applied and RLS-verified. User guides/training docs are planned in GitHub issue #17; operator-level aggregate analytics across users in #18.

## Setup

1. Install dependencies: `npm install`
2. Copy env: `cp .env.example .env.local` and fill Supabase URL + anon key.
3. Apply migrations: `supabase db push` (requires linked project) or run SQL in `supabase/migrations/`.
4. Run dev server: `npm run dev`

## Supabase

- New project named `contextswitchtracker`.
- Auth: email/password.
- RLS enabled on all tables; data scoped to `auth.uid()`.

## Calendar view (`/calendar`)

- **Agenda** (default, 2 weeks, phone friendly) and **Week** (time grid 06:00–23:00, overlapping items side by side). ← / → move a week, *This week* jumps back.
- Sources (remembered in the browser): tasks (amber), events (blue = timeline log, indigo = appointment, rose = key date), interruptions (orange, off by default), external calendars (violet, read-only, fetched server-side for the visible range).
- **First-class calendar entries:** header buttons **+ Task / + Appointment / + Key date** (or a day/slot's **+ new** form with a category picker) create tasks or calendar entries. Appointments and key dates have start/end (all-day or timed; an all-day end date spans multiple inclusive days), optional location, simple recurrence (daily/weekly/monthly/yearly), notes, attachments and their own traffic light. Multi-day all-day entries show on every covered day; recurring entries expand across the visible range (editing/deleting/moving an occurrence applies to the whole series).
- Tasks are placed by start, else due; date-only values show as all-day. Tick to complete; click any task or event to edit. Tasks open the quick editor (title/start/due/light + **Convert to event**); events open the event editor (category **Timeline log / Appointment / Key date**, privacy, dates, location, recurrence, notes, attachments, **Create linked task**, delete). Recurrences and locations appear on cards and in `.ics` (`RRULE`, `LOCATION`).
- **Non-destructive category conversion:** tasks (including Done / failed historical tasks on `/tasks`) can create a linked Calendar event; events can create a linked task. Title, notes, dates, privacy and attachments carry over (attachments are copied), and both sides keep provenance (`events.source_task_id` / `tasks.source_event_id`). Task → event archives the task instead of deleting it so outcome history stays under **Outcomes & capacity**; event → task keeps the timeline event/evidence intact. Calendar/feeds coalesce a linked task ↔ event pair into one logical item (active task primary for event→task, event + archived task milestones for task→event). A date-only task becomes an all-day entry; an undated historical task falls back to `completed_at` / `created_at` / now. In Calendar the event's category can then be changed between appointment/key date/timeline log.
- **Lifecycle milestones & archive:** Calendar task items render inline lifecycle milestones (created → started → completed/failed) with no duplicate timeline copies. Converted tasks are hidden from active task lists, Calendar queries and feeds but remain restorable under **Outcomes & capacity**; hard delete is explicit and removes outcome history.
- **Timeline log vs appointments/key dates:** Timeline, Heatmap, Dashboard timeline, Delegations context and tag time logs count only `kind = 'log'` events; Calendar, shares and exports include all event kinds.
- **Durations** (derived, no schema): timeline log events last until the next event if that starts within 2 h (otherwise 30 min), never past local midnight; appointments/key dates keep their explicit end/all-day span; interruptions last until `resolved_at` (max 4 h, otherwise 15 min). The same rule is used by the feed, share links and exports.
- **Conflicts**: an open, timed task that overlaps an external (timed) event gets a red "clashes with …" marker.
- Each day header has its **day light**; *Copy as text* copies the visible range (your own view, unredacted). *Share / export* goes to the sharing page.

## Calendar & sharing (`/calendar/share`)

Everything for broadcasting your schedule lives on the **sharing** page (Calendar → *Share / export*, or the **Share schedule** button in the nav / on the Dashboard / on Tasks).

Apply migrations first (`supabase db push`), including `20261213160000_calendar_privacy.sql` (share links, day lights, task lights), `20261225110000_sharing_preferences.sql` (`user_settings.display_name` / `merge_window_minutes`), `20261228220000_calendar_entries.sql` (`events.kind`, `ends_at`, `all_day`, `location`, `recurrence`, `privacy`), `20261229120000_task_outcomes_and_links.sql` (`tasks.closed_at` / `outcome_note` / `archived_at`, `events.source_task_id`, append-only `task_outcomes`), `20261229152000_task_dependencies.sql` (task precedence edges + cycle guard) and `20261231100000_goal_lineage.sql` (logical goal lineages, collapsed carry-over links + history). Env vars in `.env.local` (never commit): `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, and server-only `SUPABASE_SERVICE_ROLE_KEY`.

### Sharing identity & privacy

The **Sharing identity & privacy** section on `/calendar/share` saves per-user preferences in `user_settings` (not cookies; owner RLS):
- **Your name in shared exports** (`display_name`, default empty -> login email local-part, else `Me`): every shared/exported title is prefixed as `Ahmet: …` at all traffic lights. Share links and one-off/Today/Tomorrow exports apply it; the owner's personal feed is untouched.
- **Merge close events at yellow/red** (`merge_window_minutes`, slider 15–60, default 30): consecutive same-day events whose starts are within the window are merged into one block at yellow/red (`Ahmet: Title A + Title B` at yellow, `Ahmet: Busy` at red). Green never merges; tasks/interruptions don't merge.

### Export today & tomorrow (1 click)

Every main page (Dashboard/Today, Calendar, Tasks, Timeline) has a shared **traffic light + Export today (.ics) + Export tomorrow (.ics)** in the header. The traffic light picks the export transparency for both shortcuts (green/full = prefixed title + notes with very long descriptions shortened, yellow/partial = shortened title + description excerpt, red/busy = `Busy` blocks); the selected day's **day light** and each **task/event light** still apply — the least transparent wins. Green is the default. **Export today (.ics)** downloads `cst-today-YYYY-MM-DD.ics` and **Export tomorrow (.ics)** downloads `cst-tomorrow-YYYY-MM-DD.ics` (handy the night before to set up tomorrow's events) with that day's events (`VEVENT`) + tasks placed that day (start that day, or due that day without an earlier start) as `VTODO` plus a parallel calendar-app `VEVENT` mirror (calendar-only apps like Google/Apple/Outlook reject `VTODO`-only files; date-only tasks become all-day events). Each shortcut has its own **▾** menu showing that day's item count and effective day light, the same light picker, and offers **Copy today/tomorrow as text**, **Copy today/tomorrow as Markdown**, **Share today/tomorrow (privacy-safe)** (opens Share / export with the matching Today/Tomorrow range preset) and a link to the in-app guide. If the selected day's light or sharing preferences cannot be loaded, that day's export is blocked (fail closed). Empty days say so instead of downloading an empty file. On **Calendar**, the one-click exports, their menus, **Share / export**, Send a schedule and new share links all follow the active **Tasks / Events / Interruptions** checkboxes (so unchecking Events exports tasks only; external calendars are still excluded). Interruptions are off by default in the one-click export elsewhere (enable them in Send a schedule), goals are not included, and day boundaries use the browser's current time zone until #25 lands. Step-by-step recipe: [docs/USER_GUIDES.md](docs/USER_GUIDES.md) or **Guide → Export just today's or tomorrow's events & tasks** (`/guide#export-today`).

### Transparency levels ("traffic lights")

| Light | Level | Recipient sees |
|---|---|---|
| green | `full` | `Name: title` + notes (descriptions over 30 words cut to 25 + `…`); task metadata kept |
| yellow | `partial` | `Name: shortened title` (over 10 words cut to 8 + `…`) + description excerpt (25 of 30+ words + `…`); close events merged; task completion/priority/progress/sequence/source/attachments stripped; event category/location/recurrence/attachments stripped |
| red | `busy` | `Name: Busy` block only (`CLASS:PRIVATE`, `TRANSP:OPAQUE`), close events merged into one block; interruptions are not labelled as such; task metadata stripped |

Lights can be set on four things; every item is shown at the **least transparent** of them:
1. **Share link** - per person/calendar (there is no contact system yet, so one link = one audience). New links start **red**.
2. **Day** - Calendar → *Day lights* (next 14 days + any other date) or *Today shared as* on the Dashboard. Applies to that day's events, interruptions and dated tasks, in the owner's time zone (captured from the browser when a link is created/edited). A less transparent day inside a multi-day event's span or a recurring occurrence's day caps that entry too.
3. **Task** - the light on each task row (Tasks page). Undated tasks only use the link + task light.
4. **Calendar entry** - the light inside each event editor (appointments, key dates and timeline log events). At yellow/red its title/notes follow the same redaction and event category, location, recurrence and attachment links are stripped.

Example: link green × day green × task yellow → shortened title + description excerpt (task metadata stripped). Link green × day red → `Name: Busy`. Link green × event yellow → shortened title/excerpt with location, recurrence and category hidden.

### Share links (for other people)
- Calendar → *Share links*: name it after who it's for, pick a light, choose tasks/events/interruptions (interruptions off by default), then **Copy URL** / **Copy webcal://**.
- **Attachments on share links** follow fully transparent (green) items only (share link light × day light × task/event light = full); yellow/red items get no links and direct attachment URLs return `404`. Each link has an **Include photo metadata (EXIF/GPS)** checkbox, **off by default** (photos are stripped server-side with `sharp`; PDFs unchanged). Shared attachments appear as `ATTACH` entries in the ICS (`/api/calendar/share/<token>/attachments/<id>`), re-checked on every download so disabling/rotating the link or redacting the item cuts access immediately. Personal feeds and one-off exports never include attachments.
- **Preview what they see** renders the next 7 days exactly as that link will publish them. Yellow/red responses also strip task outcome/provenance metadata (`closed_at`, `outcome_note`, `source_event_id`, `source_task_id`) and archived tasks are omitted entirely.
- Endpoint: `/api/calendar/share/[token]` (same window, UTC, ETag, rate limits as the personal feed). UIDs are salted per link, so they reveal neither internal ids nor the item kind, and two recipients can't match items across links. The calendar is named "Shared schedule" (your link names stay private).
- The route **fails closed**: if lights or sharing preferences can't be loaded it returns `503` rather than an unredacted calendar.

> **Warning - links are bearer secrets.**
> - Anyone who has a link (e.g. it gets forwarded) sees what that link allows.
> - **Rotating** (or deleting) a link is the only way to revoke it; **disabling** only pauses it. After rotating, the old URL returns `404` and the recipient needs the new URL.
> - Revocation is not retroactive: whatever a calendar app already downloaded stays on that device until it next refreshes.
> - Tokens are stored in plain text in `calendar_shares` so you can copy them again. Anyone with database access (or a leak of it, or of the service-role key) can read every link. If you suspect that, rotate all links (and the personal feed).
> - Share links are never included in the JSON data export.

### Send a schedule (one-off export)
- Pick a range (Today, Tomorrow, Next 7 days, This/Next week, Custom), sources, and a **transparency light for this recipient** (day and task lights still apply).
- **Download .ics** (events as `VEVENT`; scheduled tasks as `VTODO` plus a calendar-app `VEVENT` mirror) or **Copy text** (plain/Markdown grouped by day, editable before copying).
- **Descriptions** (long ones shortened; yellow items show a short excerpt; red items none) are only included if **Descriptions** is ticked.
- The Dashboard's **Upcoming tasks** card copies the next 7 days in one click (your own view, unredacted).

### Single-item export
- Timeline events and interruptions have **export .ics** buttons; tasks have **export .ics** (`VTODO`). These are full detail, for you.

### Personal feed (full detail, only for you)
Calendar → *Your personal feed*: subscribe your own devices. It **ignores traffic lights, the owner prefix, and event merging** and includes full notes - do not give it to anyone; use share links instead.
- **Copy URL** (Google Calendar → *Other calendars → From URL*) or **Copy webcal://** / **Open in calendar app** (Apple Calendar, Outlook, Thunderbird).
- **Rotate token (revoke)** invalidates the old URL (same caveats as share links).

Feed behaviour (`/api/calendar/feed/[token]`, and share links):
- All times are UTC (`…Z`), so subscribers in any time zone see correct times.
- Window: events/interruptions and closed tasks from the last 30 days to the next 180 days; **open tasks are always included**. Override per URL with `?past=<days>&future=<days>` (max 365 / 730); the page has selectors for the personal feed.
- Tasks publish `DTSTART`/`DUE`/`SEQUENCE`/`STATUS`/`PRIORITY` as `VTODO` and, when scheduled, a `VEVENT` mirror so calendar-only apps show them too (undated tasks stay `VTODO`-only; the mirror has its own `-event` UID). Calendar entries publish `VEVENT` with explicit end/all-day spans, `LOCATION`, `RRULE` for simple recurrence and `CLASS`/`TRANSP` when redacted; timeline log events derive 30-minute blocks and interruptions 15-minute blocks. The personal feed emits recurring entries as an `RRULE` master; **share links expand recurring entries inside the feed window** so every occurrence is checked against the loaded day lights (no occurrence can bypass a red/yellow day beyond the window). Feeds/shares exclude archived tasks, window closed tasks by explicit `closed_at`, coalesce linked task↔event pairs, and share-attachment downloads fail closed for archived tasks. Closed tasks in exports/shares use `closed_at` rather than mutable `updated_at`.
- `REFRESH-INTERVAL`/`X-PUBLISHED-TTL` suggest a 15-minute poll; `ETag` + `If-None-Match` return `304` when nothing changed. `DTSTAMP` comes from each row's `updated_at`, so output is stable between polls.
- If a query fails the feed returns `503` instead of a partial calendar (a partial feed would make calendar apps delete items).

### Rate limiting (feeds, share links, data export)
`/api/calendar/feed/*`, `/api/calendar/share/*`, `/api/calendar/share/*/attachments/*`, `/api/export/*` and `/api/executions/*` are rate limited per 10 minutes (attachment downloads use their own per-token bucket): 120 requests per IP, 60 per token, and 20 unknown-token attempts per IP (then all requests from that IP get `429` + `Retry-After`). Logs show a short SHA-256 fingerprint of the token, never the token itself.
- Limits are **in-memory per server instance** (`src/lib/server/token-endpoint.ts`): on serverless hosting each warm instance counts separately and counters reset on cold start. Good enough against naive hammering/guessing; use a shared store (Redis/Upstash) or the host's firewall for hard limits.
- The client IP comes from `x-forwarded-for` / `x-real-ip`. Vercel sets these; if you self-host without a proxy that overwrites them, clients can spoof the IP (per-token limits still apply).

### External calendar subscriptions (import)
Use this to follow events from other calendars in CST.

1. Open **Calendar → Share / export** → “External calendars (import/subscribe)”.
2. Add a calendar name and its ICS URL (private Google/Outlook ICS URLs are secrets; stored in your account, fetched server-side only).
3. Click **Refresh** to load upcoming events.
4. Use **Import as event** or **Import as task** to copy an item into CST.

Notes:
- Only `http/https` URLs are accepted; fetched server-side with timeout.
- Imported items are copied into CST (no live two-way sync). *Import as event* skips an event with the same title at the same time; *Import as task* reuses the calendar UID, so re-importing is idempotent.
- Times: `TZID` (IANA, common Windows/Outlook names, `/mozilla.org/.../Europe/Berlin`-style ids) is honoured; floating times use the calendar's `X-WR-TIMEZONE`, else your browser zone. All-day items keep their date in every zone.
- **Recurring events** are expanded for the range being viewed: `RRULE` with `FREQ=DAILY/WEEKLY/MONTHLY/YEARLY`, `INTERVAL`, `COUNT`, `UNTIL`, `BYDAY` (incl. `1MO`, `-1FR`), `BYMONTHDAY`, `BYMONTH`, `BYSETPOS`; in the event's own zone (DST-safe), minus `EXDATE`, with moved/cancelled occurrences (`RECURRENCE-ID`) applied. Not supported: `BYWEEKNO`, `BYYEARDAY`, `BYHOUR`/`BYMINUTE`, `RDATE`. `STATUS:CANCELLED` events are hidden.

## Attachments (photos / PDFs)

Attach up to **10 MB/file** of JPEG, PNG, WebP, GIF or PDF to tasks, events and goals (**500 MB/user** soft quota, warning at 80%). Files are private by default (private Storage bucket, owner RLS, 5-minute signed URLs). Originals are stored **untouched with EXIF/GPS**; smaller thumbnails/display previews are generated in your browser with EXIF stripped. Add files from the edit form, drag-and-drop, clipboard paste, or **Take photo** on a phone (iOS converts HEIC to JPEG through the picker).

- **Delete:** removing a file deletes its objects, then its metadata row. Deleting a task/event/goal deletes its objects first and keeps the entity if that fails.
- **Archive:** on the **Data** page, download a ZIP with `contextswitchtracker.json` + attachment originals under `attachments/`. **Include photo metadata (EXIF/GPS)** is on by default for archives; untick it (or add `&strip_exif=1`) to strip image metadata server-side. JSON export stays metadata-only (`attachments` rows, no binaries).
- **Operator cleanup:** `npm run cleanup:attachments` (dry run) reports orphan objects and metadata rows whose original is missing; add `-- --apply` (and optionally `-- --user <uuid>`) to remove them. Uses the server-side service-role env from `.env.local`. Details: [docs/ATTACHMENTS.md](docs/ATTACHMENTS.md).

## Goals (`/goals`)

- Daily checklist with a falsifiable `done when…` criterion and notes; statuses pending/done/failed/carried; carry-over moves unfinished goals to the next day (or discard them).
- **Reorder top to bottom** within each day: drag the ⠿ handle (mouse, pen or touch), use the **↑ / ↓** buttons, or focus a goal row and press **Alt+↑ / Alt+↓**. Moves are optimistic, announce the new position for screen readers, and roll back with an error if saving fails. When a range spans several days, goals are grouped by date and never move across days.
- Order is stored in `goals.position` (compacted to `0..n-1` per date through the atomic `reorder_goals(p_date, p_ids)` RPC; migration `20261225010000_reorder_goals.sql`). New and carried-over goals append to the end.
- **Tasks ↔ goals (#29):** each goal row shows its linked tasks with the shared lifecycle badge, allows linking/unlinking (`goal_tasks`, owner RLS, many-to-many), and **Convert to task** creates a linked CalDAV task (criterion → `Done when: …`, notes preserved, goal date → date-only due, attachments copied). **Carry-over lineage:** each carried-over goal is a new version snapshot of the same logical goal (`goals.lineage_id`), not a duplicate goal. Its task links move once to the logical goal (shown as a single goal chip on the task, labelled `carried N×`) and the Goals page collapses the chain into one card at its latest visible version with an expandable **Goal history** of earlier dates, wording, criterion and notes. Unlinking removes the logical association across the lineage. Marking a goal **done** completes linked open tasks through the DB trigger (resolving the lineage) and stamps linked metric observations; the reverse never happens automatically. Goals remain private to `/goals` and data export — not in calendar views, share links, feeds or `.ics` exports.
- Dashboard shows done/total for the selected range.
- Step-by-step recipe: [docs/USER_GUIDES.md](docs/USER_GUIDES.md) or **Guide → Link tasks and daily goals** (`/guide#tasks-goals`).

## Data export (scripts / AI)

Two ways to get your data out, both read-only.

### JSON bundle for scripts and AI
`GET /api/export/<token>` returns one JSON document with your goals, `goal_tasks`, events, interruptions, metrics, tasks, `task_outcomes`, `task_dependencies`, `task_executions`, tags, `event_tags`, metric definitions, commitments, commitment history, commitment edits and attachments (metadata only — no binaries).

1. Run migrations (`supabase db push`) so `export_tokens` exists.
2. Open **Data** in the nav → **Create export token**.
3. Copy the URL (it contains a secret token) and feed it to a script/notebook/model.

Query parameters:
- `?days=90` — only time-based rows (events, interruptions, metrics, tasks, history) from the last N days; defaults to everything.
- `?datasets=events,metrics,tasks` — subset of the bundle (`attachments` is also a valid dataset key).
- `?format=zip` — return a ZIP archive: `contextswitchtracker.json` plus attachment originals under `attachments/<tasks|events|goals>/<entity-id>/<attachment-id>-<filename>`. Add `&strip_exif=1` to strip image EXIF/GPS server-side (PDFs unchanged; originals untouched by default). `&datasets=...` also limits which attached files are bundled.
- Datasets also include `task_outcomes` (append-only durable closure/success/failure history; hard-deleting a task cascades its outcomes), `task_dependencies` (precedence edges: blocked task → prerequisite, hard/soft, note, waiver timestamp) and `task_executions` (execution ledger timings/actors; automation token hashes are never exported).

Response shape: `{ schema: "cst.export.v1", generated_at, filters, counts, data: { <dataset>: [...] } }`. Rows are raw table rows with ISO-8601 (UTC) timestamps, so you can join them by id.

```bash
curl -s "http://localhost:3000/api/export/<token>?days=30&datasets=events,metrics" > cst.json
curl -s "http://localhost:3000/api/export/<token>?format=zip" -o cst-archive.zip
curl -s "http://localhost:3000/api/export/<token>?format=zip&strip_exif=1" -o cst-archive-stripped.zip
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
| `due_at` + `due_all_day` | `DUE` (UTC date-time, or `VALUE=DATE` when date-only) |
| `dtstart_at` + `dtstart_all_day` | `DTSTART` (same rule; if only one of start/due is date-only, both are written as date-times, as RFC 5545 requires) |
| `priority` (0–9) | `PRIORITY` (0 = undefined, 1 = highest) |
| `status` | `STATUS` (`NEEDS-ACTION`, `IN-PROCESS`, `COMPLETED`, `CANCELLED`) |
| `completed_at` / `percent_complete` | `COMPLETED` / `PERCENT-COMPLETE` |
| `closed_at` / `outcome_note` / `archived_at` | CST outcome/archive metadata (not standard VTODO; `closed_at` is the durable success/failure moment, `archived_at` hides converted tasks from active views) |
| `list_id` (`task_lists`) | collection / `CATEGORIES` |
| `parent_id` | `RELATED-TO;RELTYPE=PARENT` (decomposition / subtasks) |
| `task_dependencies` | `RELATED-TO;RELTYPE=DEPENDS-ON` on blocked task → prerequisite; hard precedence also `RELATED-TO;RELTYPE=FINISHTOSTART` on prerequisite → blocked task (RFC 9253 direction) |
| `sequence` | `SEQUENCE` |

- **Export**: per-task `export .ics` and **Export visible (.ics)** emit real `VTODO` components (not `VEVENT`), importable by Nextcloud Tasks, Vikunja, Tasks.org, Thunderbird, etc. Dependency edges use standard RFC 5545/RFC 9253 `RELATED-TO` relations only (no custom ICS fields); inactive/waived edges are omitted and bulk exports only include relations between exported tasks.
- **Import**: **Import tasks (.ics / VTODO)** accepts a file or pasted iCalendar; existing `UID`s are skipped, so re-import is idempotent, `RELATED-TO` parents are linked after insert, and `DEPENDS-ON`/`FINISHTOSTART` relations are resolved into `task_dependencies` after all tasks exist (`DEPENDS-ON` → soft, `FINISHTOSTART` → hard, hard wins on duplicates, cycles skipped).
- **Feed**: the calendar feed (`/api/calendar/feed/[token]`) publishes tasks as `VTODO` with their UID/status/priority/start/due date plus a `VEVENT` mirror for scheduled tasks (all open tasks, plus tasks closed within the feed window), projecting active dependency relations between included tasks.
- **Times**: start and due each take a date plus an optional time. Leaving the time empty makes it date-only (stored as 23:59 local for due, 00:00 local for start, with the `*_all_day` flag). `VALUE=DATE` needs the owner's zone: the browser's for downloads, `calendar_feeds.time_zone` (synced when you open the Calendar page) for the personal feed, `calendar_shares.time_zone` for share links.
- **SEQUENCE** increases on every edit that calendar clients care about (title, notes, dates, priority, status, done), so subscribed apps pick up changes.
- **Quick add** (Dashboard card, Timeline → *Tasks today*): `Send report due:fri@14 start:tomorrow !high +Work`
  - `due:` / `start:` accept `today`, `tomorrow`/`tmr`, weekday names (next occurrence, today included), `+3d`, `+2w`, `YYYY-MM-DD`, optionally `@14`, `@9:30`, `@14:00`.
  - `!1`…`!9` or `!high` / `!med` / `!low` set the RFC 5545 priority; `+List` picks (or creates) a task list. Anything not understood stays in the title and is flagged.
- **Overdue**: the nav shows a red count on **Tasks**; the Dashboard card lists overdue + next 7 days with a done checkbox.
- **Dependencies / precedence (`task_dependencies`):** distinct from decomposition (`parent_id`) and goal alignment (`goal_tasks`). On Tasks, use **+ Waiting for** (prerequisite) and **+ Blocks** (dependent) in a task's Dependencies panel; edges are hard (default) or soft, optional note, unique pair, no self/cross-owner/cycles (DB trigger), owner RLS, indexed both endpoints. Blocked/ready is derived only (no non-standard VTODO status): active hard prerequisites must be non-archived `COMPLETED`; failed/cancelled/archived/missing prerequisites do not silently satisfy — **waive**/restore or **unlink** explicitly. Badges and the readiness filter show blocked/ready/soft-waiting/blocks, dependency rows surface running/delegated actors from `task_executions`, and after-the-fact edges never rewrite dates/`closed_at`/outcomes/history — the panel only warns and suggests rescheduling/delegation. Waived edges stay as audit metadata and are omitted from ICS export.
- **Day load & clutter (`/load`):** per-day intensity from open tasks (starting / due / ongoing = `IN-PROCESS` spanning the day) plus calendar appointments/key dates (recurring expanded; timeline logs excluded; linked task↔event pairs coalesced): calm 0–2, busy 3–4, cluttered 5+. Pending tasks with wide start→due windows count only on start/due days, not every day between. Contiguous busy/cluttered days form clusters. Horizon presets 14/30/60/90/180/365 days plus a custom 1–730-day horizon. Explicit **Push +1d**, **Next calm day**, and **Split** actions (plus cluster push / split peak day) move anchored start/due tasks and calendar events, producing a preview of every move and before → after day intensity; in preview you can override each target day (earlier or later), keep an item on its original day, or reset to the suggestion — dates are applied only on confirmation. Hard dependencies cascade open dependents later so precedence holds (shown in the preview), soft edges only warn, ongoing in-process spans stay put, split warnings break down unmovable load and horizon limits, recurring event moves shift the whole series with a warning, and past dates/statuses/outcomes/history are never rewritten. Pure planner: `src/lib/utils/dayLoad.ts` (+ test); UI: `LoadView`, `useLoadEvents`.
- **Task history** (`/tasks#history`): outstanding-tasks line plus stacked close bars per local day — green = successful completion, red = failure — with separate today/range success and failed counts. Closes come from the append-only `task_outcomes` ledger (backfilled from existing closed tasks), so they survive re-opens, later edits and archive; `tasks.closed_at` is the explicit close moment while `updated_at` stays last-modified. The chart links to **Outcomes & capacity** (`/outcomes`).
- **Outcomes & capacity** (`/outcomes`): durable success/failure counts and success rate, last-30-day capacity, outcome history with optional closure/learning notes (`tasks.outcome_note`, synced to the latest outcome row — never an automatic Timeline entry), explicit **Record as Timeline evidence** (creates a `kind='log'` event with task privacy and inferred list tags), inferred task-list category ↔ timeline-tag rollups (from name/category overlap and linked task↔event provenance; no manual matrix), archived/converted tasks with provenance, **Restore to active** and explicit **Hard delete** (removes task, attachments and outcome history).
- **Goal-style lifecycle (#29):** tasks stay CalDAV `VTODO` rows but gain the same daily vocabulary shown on goals via a shared badge (`StatusBadge` + `src/lib/utils/lifecycle.ts`): overdue open tasks show **carried**; **Carry over** moves the due date to today at the same local time (all-day stays 23:59), while **Failed** maps to `STATUS:CANCELLED`, and **Reset** returns to `NEEDS-ACTION`. Tasks have no manual drag ordering — taxonomy/lists stay primary.
- **Links and conversion with goals (#29):** `goal_tasks` is a many-to-many owner-RLS join table; link/unlink tasks from either the Tasks page or a goal row. **Convert to today's goal** (from a task) and **Convert to task** (from a goal) create a linked counterpart preserving notes (`criterion` becomes `Done when: …`), mapping statuses explicitly (`COMPLETED`↔`done`, `CANCELLED`↔`failed`, open↔`pending`), using end-of-day due dates for goals, and copying attachments.
- **Task ↔ calendar entry conversion:** every task row (including **Done / failed** historical tasks) has **Convert to event** (creates a linked calendar appointment, copies attachments, archives the task — history/provenance kept); Events/Timeline editors have **Create linked task** (keeps the event/evidence, copies attachments, infers a list from event tags via the category↔tag matrix). Both directions persist provenance links and are non-destructive; archived tasks are restorable under `/outcomes`. After converting a task you can change the event's category to key date or timeline log in the event editor.
- **One-directional propagation:** marking a goal **done** completes its linked open tasks (already cancelled/completed tasks are untouched, `SEQUENCE` bumps) and stamps `goal_completed_at` on linked `metrics` rows that already have `goal_id` — no metric values are invented. Resetting the goal clears the metric stamp but leaves tasks completed. Tasks and metrics never change a goal's status automatically (goals require human assessment). Goals stay private to `/goals` + JSON/ZIP export and are never in calendar/share/ICS.
- **Nested `task_lists`** are not deleted with a list; tasks fall back to "no list" (`ON DELETE SET NULL`).

### Execution time tracking — own vs delegated/machine (#33)

Tasks carry an additive **execution ledger** (`task_executions`, migration `20261226190000_task_executions.sql`, policy fix `20261226191000_task_executions_policy_fix.sql`):

- Each row is a run node: `task_id`, optional `parent_execution_id` (delegation tree; same task + owner enforced by trigger), explicit `origin` (`internal` = self-initiated by you, `external_request` = a boss/manager/parent etc. above you requested it, `delegation` = child run), `actor_type` (`self`, `machine`, `person`), `actor_label`, `source` (`manual`, `api`, `cli`), `started_at`, `ended_at`, `status` (`running`, `completed`, `failed`, `cancelled`), optional `external_id` (per-owner idempotency key) and short `note`. **Never store commands, prompts, outputs, env vars or secrets** there — only timing/actor metadata.
- Durations are derived from timestamps (no stored duration). Task rows show **own time** vs **delegated** (machine/people) and both **summed work duration** and **wall-clock union** (overlapping parallel runs don't masquerade as latency). Manual UI on `/tasks`, **Calendar** (`/calendar`), the Dashboard **Upcoming** card and Timeline → **Tasks today**: **Start own time** (one click), **Start delegated time** (opens the delegated run form ready to start now; label/parent/origin optional), and **+ Log / start a run** for any past or custom run. On Calendar the tracker appears inline on each Agenda task row and expanded in the task editor (Agenda/Week); the Dashboard/Timeline task lists embed the same panel under each task. Runs can be stopped/failed/cancelled while running, edited for times/label/note, and deleted (a node cascades nested delegations). Deleting a task or parent cascades runs.
- **Automation API** (bearer tokens stored only as SHA-256 hashes in `automation_tokens`, created/rotated/revoked on `/tasks`; raw token shown once):
  - `POST /api/executions/start` — `task_id` or `task_uid`; optional `parent_execution_id` (pass the parent run id to nest child delegations; runners can propagate `CST_PARENT_EXECUTION_ID`), `actor_type` (default `machine`), `actor_label`, `origin`, `started_at` (ISO-8601 with timezone, normalized UTC), `external_id` (idempotent start), `source` (`api`/`cli`), `note`.
  - `POST /api/executions/finish` — `execution_id` or `external_id`; optional `status` (default `completed`, or `failed`/`cancelled`), `ended_at`, `note`. Idempotent for already-finished runs (same status → 200 with `idempotent: true`).
  - Both use `Authorization: Bearer <token>`, are rate limited with the shared token-endpoint limits, validate ownership/tree/origin/time, log only fingerprints on rate-limit misses, and never accept/store secret-bearing fields.
- **Privacy/export:** executions belong only to the owner (RLS). They are included in the owner-only JSON/ZIP data export (`task_executions`) but **never** in share links, personal feeds, ICS/text exports or attachment bundles. Automation token hashes are never exported. Telemetry counts action names only (no labels/notes/ids).
- **Stacked delegation timeline (#35):** Timeline → **Delegations** (`DelegationsView`) shows a read-only stacked layout: owner lane at top (own time + events/interruptions as context) and actor lanes grouped by `actor_type + actor_label`, ordered by tree depth then label; same-task parent→child runs are connected, lineage is highlighted when selecting a block, running runs pulse, filters cover actor types/running/text, range follows the timeline presets, and a keyboard/screen-reader-friendly list fallback is available.

Apply migration `20261225130000_goal_task_links.sql` for `goal_tasks`, the goal-completion trigger and `metrics.goal_completed_at`. Live verification passed 27/27 checks on 2026-12-25 (owner RLS isolation, link cascade, one-way propagation). Apply `20261229152000_task_dependencies.sql` for `task_dependencies` (owner RLS, cycle/self/same-owner trigger).

Apply the migrations (`supabase db push`): `20261210190000_tasks_caldav.sql` backfills UIDs/status; `20261213170000_task_scheduling.sql` adds the all-day flags (backfilling 23:59 Copenhagen due dates as date-only) and `calendar_feeds.time_zone`. Until it is pushed, task writes retry without the new columns, so the app keeps working.

## Secrets

Never commit `.env*`. Only `.env.example` is tracked. Automation API tokens for `/api/executions/*` are generated in the browser, stored server-side only as SHA-256 hashes (`automation_tokens`), shown once, and never exported or logged. Raw tokens belong in the runner's environment (or `.env.local` for local scripts); rotate/delete them on `/tasks` if leaked.
