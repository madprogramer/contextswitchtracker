# Functionality & architecture (flowcharts)

A reference for remembering how contextswitchtracker works and where to find things.
Diagrams are Mermaid; GitHub renders them directly. Optional feature-usage telemetry is described in [TELEMETRY.md](TELEMETRY.md).

## 1. System overview

```mermaid
flowchart LR
  U["You (browser)"] -->|"HTTPS + Supabase session cookie"| APP["Next.js app (Vercel or local)"]
  APP -->|"anon key + RLS (your session)"| DB[("Supabase Postgres + Auth")]
  APP -->|"service-role key (server-only routes)"| DB
  APP -->|"fetch ICS URL server-side"| EXT["External calendars (ICS feeds)"]
  CAL["Calendar apps: Apple, Google, Outlook, Thunderbird"] -->|"poll token URL (feed or share)"| APP
  SCRIPT["Scripts / notebooks / AI"] -->|"GET /api/export/token"| APP
```

- **Browser** — React client components talk directly to Supabase with the anon key; Row Level Security (RLS) scopes every row to `auth.uid()`.
- **Server routes** — token-authenticated routes (`/api/calendar/feed/*`, `/api/calendar/share/*`, `/api/export/*`) and some subscription/export helpers use the server-only `SUPABASE_SERVICE_ROLE_KEY` through `src/lib/supabase/admin.ts`.
- **Secrets** — `.env.local` (never committed): `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`.

## 2. Routes and navigation

| Route | View | What it does |
|---|---|---|
| `/login` | `app/login/page.tsx` | Email/password sign in or sign up |
| `/auth/callback` | `auth/callback/route.ts` | Exchanges an auth code for a session |
| `/` | `DashboardView` + `UpcomingCard` | Goals/events/interruptions overview, today's traffic light, quick-add, overdue + next-7-days tasks, one-click "Copy as text" week, **Export today / Export tomorrow** (.ics/text) |
| `/tasks` | `TasksView` | Task lists, **Export today / Export tomorrow** header actions, VTODO import/export, task traffic lights, per-task .ics export, **Move to event** (including Done/failed historical tasks); goal-style lifecycle (carried/failed/reset) + goal links/conversion; scheduling reminder for overdue/missing-due tasks + bulk start/due assignment; task history chart (outstanding per day + closed per day); photo/PDF attachments; own vs delegated/machine execution ledger (`TaskExecutionPanel`) + automation token management |
| `/timeline` | `TimelineView` | **Export today / Export tomorrow** header actions, timeline-log event/interruption/metric capture, tags, range filters, event editor + **Move to task**, tabs: Timeline · Tasks today · Metrics · Heatmap · Delegations (stacked actor lanes, #35); photo/PDF attachments on events |
| `/goals` | `GoalsView` | Daily goals, statuses (pending/done/failed/carried), carry-over, falsifiable "done when" criterion; manual top-to-bottom ordering (drag handle, ↑/↓, Alt+Arrow; grouped by day for multi-day ranges); linked tasks (many-to-many) + convert to task; photo/PDF attachments |
| `/commitments` | `CommitmentsView` | Long-term time allocations and objectives, history/revisions, review dates |
| `/calendar` | `CalendarView` | Agenda (2 weeks) + week grid, source toggles, quick edit/create (tasks, appointments, key dates; all-day/multi-day, location, recurrence, privacy), event editor with category conversion + **Move to event/task**, day lights, external overlays, conflicts, "Copy as text", **Export today / Export tomorrow** |
| `/calendar/share` | `CalendarHubView` | Share links, day lights, one-off schedule export (`?preset=today|tomorrow#export` presets Today/Tomorrow; `?sources=tasks,events,…` preselects source filters from Calendar), personal feed, external calendar subscriptions |
| `/data` | `DataExportView` | Create/rotate JSON export token for scripts/AI; ZIP archive export with EXIF/GPS toggle; attachment storage usage + delete-all; opt-in telemetry switch + delete-all |
| `/usage` | `UsageView` | Hot / warm / languishing / retired feature usage from opt-in telemetry (7/30/90-day counts) |
| `/guide` | `GuidePage` (server page) | In-app guides: link tasks and daily goals (`/guide#tasks-goals`), calendar entries and category conversion (`/guide#calendar-entries`), task time/delegations (`/guide#task-time`), export just today's or tomorrow's events & tasks (`/guide#export-today`), mirrored in `docs/USER_GUIDES.md` |

Public token routes (excluded from the auth proxy in `proxy.ts`):

| Route | Auth | Purpose |
|---|---|---|
| `/api/calendar/feed/[token]` | token | Personal full-detail ICS feed |
| `/api/calendar/share/[token]` | token | Privacy-redacted ICS feed for one recipient (`ATTACH` links for fully transparent items) |
| `/api/calendar/share/[token]/attachments/[id]` | token | Token-gated attachment download; mirrors current item transparency; strips EXIF unless the link opted in |
| `/api/export/[token]` | token | JSON data bundle (`?format=zip` adds attachments as a ZIP; `?strip_exif=1` strips image metadata) |
| `/api/calendar/subscriptions/events` | Supabase session | Fetch + parse external ICS URLs server-side |

## 3. Authentication flow

```mermaid
flowchart TD
  A["Open any app page"] --> B{"proxy.ts updates Supabase session cookies"}
  B --> C["app/(app)/layout.tsx: supabase.auth.getUser()"]
  C --> D{"Signed in?"}
  D -->|no| E["redirect to /login"]
  D -->|yes| F["Render Nav + page"]
  E --> G["/login: signInWithPassword or signUp"]
  G -->|success| F
  G -->|error| G
```

Token routes skip the auth proxy and identify the owner from the token row in the database instead.

## 4. Database map

All user tables have RLS ("own rows only"). Migrations live in `supabase/migrations/`.

```mermaid
erDiagram
  USERS ||--o{ GOALS : has
  USERS ||--o{ EVENTS : has
  USERS ||--o{ INTERRUPTIONS : has
  USERS ||--o{ TASKS : has
  USERS ||--o{ TASK_LISTS : has
  USERS ||--o{ METRICS : logs
  USERS ||--o{ METRIC_DEFINITIONS : defines
  USERS ||--o{ TAGS : owns
  USERS ||--o{ COMMITMENTS : commits
  USERS ||--o{ CALENDAR_FEEDS : subscribes
  USERS ||--o{ CALENDAR_SUBSCRIPTIONS : follows
  USERS ||--o{ EXPORT_TOKENS : shares
  USERS ||--o{ CALENDAR_SHARES : shares
  USERS ||--o{ DAY_PRIVACY : marks
  USERS ||--o{ ATTACHMENTS : stores
  TASKS ||--o{ ATTACHMENTS : has
  EVENTS ||--o{ ATTACHMENTS : has
  GOALS ||--o{ ATTACHMENTS : has
  GOALS ||--o{ GOAL_TASKS : linked
  TASKS ||--o{ GOAL_TASKS : linked

  EVENTS ||--o{ EVENT_TAGS : tagged
  TAGS ||--o{ EVENT_TAGS : applied
  EVENTS ||--o{ INTERRUPTIONS : anchors
  TASK_LISTS ||--o{ TASKS : contains
  TASKS ||--o{ TASKS : subtask
  COMMITMENTS ||--o{ COMMITMENT_TIME_LOGS : logs
  COMMITMENTS ||--o{ COMMITMENT_HISTORY : snapshots
  COMMITMENTS ||--o{ COMMITMENT_REVISIONS : revisions
```

Key tables:

- `events` — timeline log markers plus first-class calendar entries: `occurred_at`, `title`, `notes`, `kind` (`log` default / `appointment` / `key_date`), `ends_at`, `all_day`, `location`, `recurrence` (`daily`/`weekly`/`monthly`/`yearly` or null), and per-entry `privacy` (`full`/`partial`/`busy`); migration `20261228220000_calendar_entries.sql`. Legacy/log events derive durations at read time; appointments/key dates keep explicit/all-day spans.
- `interruptions` (`occurred_at`, `resolved_at`, `event_id`) — branches on the timeline.
- `tasks` — CalDAV-shaped: `uid`, `title`, `notes`, `due_at`, `dtstart_at`, `due_all_day`, `dtstart_all_day`, `priority`, `status`, `percent_complete`, `completed_at`, `list_id`, `parent_id`, `sequence`, `privacy`.
- `goals` — daily checklist with `status` (`pending` / `done` / `failed` / `carried`), `criterion`, date, `position` (manual order per day, compacted by `reorder_goals(date, uuid[])`, migration `20261225010000_reorder_goals.sql`).
- `goal_tasks` — owner-RLS many-to-many link between a goal and a task (`goal_id`, `task_id`, cascade on both); migration `20261225130000_goal_task_links.sql`.
- `metrics` + `metric_definitions` — numeric observations tied to a metric name/category; nullable `goal_id` plus `goal_completed_at` stamped/cleared when a linked goal is marked done/reset (no values invented).
- `tags` + `event_tags` — tags and optional categories on events.
- `commitments`, `commitment_time_logs`, `commitment_history`, `commitment_revisions` — long-term allocations/objectives and their history.
- `calendar_feeds` — personal ICS feed token, include flags, `time_zone`.
- `calendar_shares` — per-recipient share links: name, token, level, include flags, `include_exif` (default false; strip photo metadata on attachment downloads), `time_zone`, `last_accessed_at`, `rotated_at`.
- `day_privacy` — per-day traffic light (`user_id`, `date`, `level`); no row = `full`.
- `user_settings` — per-user preferences (`telemetry_enabled`, plus sharing `display_name` and `merge_window_minutes` 15–60 from `20261225110000_sharing_preferences.sql`); owner-only RLS.
- `calendar_subscriptions` — external ICS URLs (server-side only) + display name/color.
- `export_tokens` — JSON export bearer tokens.
- `attachments` — owner-only metadata for photo/PDF blobs in the private Supabase Storage bucket `attachments` (originals untouched; client-generated thumb/display derivatives; exactly one of `task_id`/`event_id`/`goal_id`; cascades on entity delete). Migration `20261220020000_attachments.sql`.

## 5. Schedule model & shared API (`src/lib/utils/schedule.ts`)

Used by the personal feed, share links, one-off export, calendar view, Upcoming card and the one-click **Export today / Export tomorrow** components.

```mermaid
flowchart TD
  A["events / interruptions / tasks rows"] --> B["eventFromRow / taskFromRow"]
  B --> C["expandRecurringEvents(items, from, to, timeZone) on clients"]
  C --> D["deriveEventEnds(items, timeZone)"]
  D --> E{"Consumer"}
  E -->|personal feed| F["scheduleToICS (UTC, RRULE master for recurring events, VTODO + VEVENT mirror for scheduled tasks)"]
  E -->|share link| G["expand recurring within feed window → applyPrivacy(items, ctx)"] --> H["scheduleToICS (salted UIDs, redacted)"]
  E -->|one-off export| I["applyPrivacy"] --> J["scheduleToICS or scheduleToText"]
  E -->|"export today/tomorrow"| K["exportDayItems: applyPrivacy (export × day × task/event lights)"] --> L["scheduleToICS or scheduleToText"]
  E -->|calendar view| M["toCalItems: multi-day all-day split, day placement, durations, conflicts"]
```

Derived durations (`deriveEventEnds`, no schema change):

- Explicit `ends_at` (appointments, key dates, multi-day/all-day entries) is preserved. All-day entries without an end are a single all-day block.
- A timeline log event without an explicit end lasts until the next event if that starts within **2 h**, otherwise **30 min**; always at least 5 min and never past the owner's local midnight.
- An interruption lasts until `resolved_at`, at most **4 h**, otherwise **15 min**.
- `DURATION_RULES` in `src/lib/utils/schedule.ts` holds the constants.

Calendar entries and conversion:

- Event kinds: `log` (default timeline marker), `appointment`, `key_date`. Timeline, Heatmap, Dashboard timeline, Delegations owner context and tag time logs query only `kind = 'log'`; Calendar, share links, feeds and `.ics`/text exports include all event kinds.
- `expandRecurringEvents(items, from, to, timeZone)` expands `daily`/`weekly`/`monthly`/`yearly` masters into concrete occurrences (stable `<id>~<occKey>` ids, series metadata retained for editing the master) on the client; server personal feeds keep the RRULE master and shared feeds expand inside the feed window for per-occurrence privacy.
- `toCalItems` splits all-day/multi-day entries per covered day (keys `${kind}-${id}-${day}`) and carries event kind/location/recurrence for styling; calendar cards use distinct indent/rose colours for appointments/key dates and show `↻`/`@ location`.
- `calendarConversion.ts` provides pure `taskToEventDraft` / `eventToTaskDraft` builders. UI handlers copy attachments via `useAttachments.copyForEntity`, remove the source attachments/row, and track `task.convert_to_event` / `event.convert_to_task`. Date-only tasks/events map to all-day; multi-day all-day maps to start+due all-day task fields; undated tasks use `completed_at`/`created_at`/now.

`ical.ts` provides RFC 5545 helpers: UTC formatting, TEXT escaping, byte-safe 75-octet line folding, `buildVEvent` (with zone-aware `VALUE=DATE` all-day support), `buildCalendar` (name, refresh interval, ETag support), and DST-safe zone helpers (`zonedToUtc`, `zonedParts`, `localDateIn`). `vtodo.ts` builds/parses VTODO with `VALUE=DATE` support.

`scheduleToICS` emits every scheduled task as **both** a `VTODO` and a `VEVENT` mirror (`taskEventUid(uid)` gives the mirror a stable `-event` UID, e.g. `cst-task-…@…` + `cst-task-…-event@…`). Calendar-only apps (Google/Apple/Outlook) ignore `VTODO` and reject `VTODO`-only files ("No valid events were found"), while Reminders/Nextcloud Tasks/Thunderbird consume the `VTODO`. The mirror follows the task's day/start/due: date-only tasks become all-day events on their local date, timed start+due on the same day span that day, otherwise a 30-minute block at the start (or due if no start). Undated tasks stay `VTODO`-only; privacy `CLASS`/`TRANSP` and attachment links mirror the task's redaction.

## 6. Sharing & privacy flow

```mermaid
flowchart TD
  A["Share link level: full / partial / busy"] --> M["effectiveLevel = least transparent of all"]
  B["Day light from day_privacy (missing = full); covers multi-day span + recurring occurrence days"] --> M
  C["Task light from tasks.privacy OR event light from events.privacy (default full)"] --> M
  M --> E{"Effective level"}
  E -->|full| F["Name: title + notes (long descriptions shortened)"]
  E -->|partial| G["Name: shortened title + description excerpt; task metadata neutralized"]
  E -->|busy| H["Name: Busy block; no interruption label; task metadata stripped"]
  F --> R["applyPrivacy"]
  G --> R
  H --> R
  R --> M2["Merge close same-day events at yellow/red (15–60 min window)"]
  M2 --> S["Salt UIDs per link: shareUid(salt, uid)"]
  S --> T["scheduleToICS: CLASS/TRANSP + redacted content"]
```

Days are evaluated in the **owner's** time zone (`calendar_shares.time_zone` / browser zone), not the server's.

Redaction rules in `applyPrivacy` (`src/lib/utils/schedule.ts`), shared by share links, one-off exports, day exports (today/tomorrow) and previews:

- **Owner prefix**: `user_settings.display_name` (fallback: login email local-part, else `Me`) prefixes every exported/shared title as `Name: …` at every light. The personal feed skips redaction/prefixing entirely.
- **Text limits**: green/full descriptions over 30 words keep the first 25 + `…`; yellow/partial titles over 10 words keep the first 8 + `…` and descriptions over 30 words keep 25 + `…`. Red/busy shows only `Name: Busy`.
- **Yellow/red merging**: consecutive same-day events (events only, not tasks/interruptions) whose starts are within `merge_window_minutes` (15–60, default 30) merge into one block spanning first start to last end; yellow joins titles (`Name: A + B`) and description excerpts, red collapses to one `Name: Busy` block. Green never merges, and different local days never merge.
- **Task cleanup**: yellow/red tasks keep title (shortened at yellow), timing and description excerpt (yellow), but completion status, priority, percent-complete, `COMPLETED`, sequence, source-event link and attachments are stripped/neutralized (`STATUS:NEEDS-ACTION`).
- **Event privacy & context stripping**: yellow/red calendar entries keep redacted title/notes but drop category, location, recurrence (`RRULE` absent), attachment links and `series*` privacy; shared attachment downloads re-check link × day × event light. Multi-day entries are capped by any less-transparent day in their span, and recurring masters by less-transparent days in the loaded window (shared feeds expand occurrences so future occurrences cannot bypass a day light outside the window).
- **Interruptions**: `[Interruption]` appears only at full transparency, after the owner prefix (`Name: [Interruption] …`); yellow drops the marker and red shows `Name: Busy`.

### Share link request pipeline

```mermaid
flowchart TD
  A["GET /api/calendar/share/TOKEN"] --> B{"Rate limit ok?"}
  B -->|no| L["429 Too Many Requests"]
  B -->|yes| C{"Enabled share link found?"}
  C -->|no| N["404 Not Found"]
  C -->|yes| D["loadFeedItems with privacy + loadDayLevels + loadSharingPreferences"]
  D --> E{"Any DB query error?"}
  E -->|yes| U["503 unavailable (fail closed)"]
  E -->|no| F["deriveEventEnds in owner's zone"]
  F --> G["applyPrivacy: link × day × task, owner prefix, close-event merge, salted UIDs"]
  G --> H["Touch last_accessed_at at most hourly"]
  H --> I["scheduleToICS: UTC, generic calendar name 'Shared schedule'"]
  I --> J{"If-None-Match matches ETag?"}
  J -->|yes| K["304 Not Modified"]
  J -->|no| O["200 text/calendar + ETag"]
```

- UIDs are stable across light changes so apps update items instead of duplicating them, and unlinkable across links.
- The route fails closed (503) if lights or sharing preferences can't be loaded; a partial feed would make calendar apps delete items.
- `calendar_shares` tokens are stored in plain text (re-copyable) and treated as bearer secrets; rotate/delete to revoke, disabling only pauses. Share links are excluded from the JSON export.
- Preview ("Preview what they see") runs `applyPrivacy` on the next 7 days in the browser.

### Share link UI lifecycle

```mermaid
flowchart LR
  A["Create link: name, level (default busy), include flags"] --> B["Copy URL / webcal://"]
  B --> C["Preview redacted next 7 days"]
  C --> D["Rename / change level / toggle enabled"]
  D --> E["Rotate token (old URL 404s) or Delete"]
```

### One-off export ("Send a schedule")

1. Pick range preset (today, tomorrow, next 7 days, this/next week, custom) and sources. `/calendar/share` query params preselect them: `?preset=today` / `?preset=tomorrow` (used by **Share today / Share tomorrow**) and `?sources=tasks,events,interruptions,unscheduledTasks` (used by Calendar's **Share / export** and the menu's Share links so source filters carry over; omitted/invalid keeps defaults).
2. Pick a **recipient light**; day and task lights still apply via `applyPrivacy`.
3. Download `.ics` (events `VEVENT`; scheduled tasks `VTODO` + calendar-app `VEVENT` mirror; descriptions included when "Descriptions" is ticked, long ones shortened at green and excerpts at yellow) or copy text/Markdown (editable before copying).

### Export today & tomorrow (owner one-click, #32)

- `TodayExport` (`src/features/calendar/components/TodayExport.tsx`) is mounted in the Dashboard's Upcoming card and the Calendar, Tasks and Timeline headers. Helpers live in `src/features/calendar/todayExport.ts`: local-day bounds via `scheduleBounds('today')`, `exportDayFilename` (`cst-today-YYYY-MM-DD.ics` / `cst-tomorrow-YYYY-MM-DD.ics`), title `Schedule YYYY-MM-DD`, sources = events + tasks (starting/due on the selected day; interruptions and undated tasks off), browser time zone until #25. `exportDayShareHref` / `exportDayKey` support both days; the component shares one export light between independent today and tomorrow schedules/day lights.
- **Traffic lights + sharing preferences**: a shared `TrafficLight` picker sits inline before the two buttons (default `full`/green; yellow = shortened title + description excerpt, red = `Busy` blocks). `exportDayItems` (via `applyPrivacy`) uses export light × that day's day light (`useDayPrivacy(todayKey, tomorrowKey)`, independent per day) × task light — least transparent wins; every level prefixes `user_settings.display_name`; long descriptions shorten at green, yellow titles/descriptions shorten to excerpts and tasks lose metadata, red items get `CLASS:PRIVATE` + `TRANSP:OPAQUE`, yellow `CLASS:CONFIDENTIAL`; yellow/red close same-day events merge using `merge_window_minutes`. Today and tomorrow are independent: today's day light never caps tomorrow's export. If the selected day's light or sharing preferences fail to load, that day's export is blocked fail-closed with a visible notice; one day's schedule failure doesn't block the other.
- Each main button downloads that day's `.ics` (events `VEVENT`; tasks `VTODO` plus the calendar-app `VEVENT` mirror so tasks-only exports import into Google/Apple/Outlook; descriptions follow the effective light and are included when `includeNotes` is true). Each `▾` menu shows `Today|Tomorrow · N items`, the active sources (e.g. `tasks` when filtered), the effective day light, the same picker, offers **Copy today/tomorrow as text**, **Copy today/tomorrow as Markdown**, **Share today/tomorrow (privacy-safe)** linking to `/calendar/share?preset=today|tomorrow&sources=…#export` (source filters included), and the guide `/guide#export-today`. Empty days give a visible "Nothing scheduled today/tomorrow" message instead of downloading an empty file; failures show an inline notice.
- **Source filters:** `TodayExport` accepts optional `sources` (default events + tasks). `CalendarView` passes its active `Tasks / Events / Interruptions` checkboxes (`scheduleSources`) so a tasks-only Calendar view exports tasks only; external calendars and unscheduled/undated open tasks are not part of day exports. `dayExportSources` merges overrides with defaults; `exportDaySourcesLabel` drives button titles, menu copy, empty notices and the inline `Sources:` label; `exportDaySourcesQuery` / `exportDaySourcesFromQuery` encode/decode the `sources` URL param; `calendarShareHref` builds Calendar's **Share / export** link. Calendar's Share / export link, the menu's Share links, the Send a schedule form and new share links created from that page all start with the same source selection (new share links persist `include_tasks` / `include_events` / `include_interruptions`; existing links keep their own flags).
- Counts-only telemetry: `share.export_today_ics`, `share.export_today_text`, `share.export_tomorrow_ics`, `share.export_tomorrow_text`. Guide: `/guide#export-today` and [USER_GUIDES.md](USER_GUIDES.md).

## 7. Feed pipeline (`/api/calendar/feed/[token]`)

```mermaid
flowchart TD
  A["Calendar app polls /api/calendar/feed/TOKEN"] --> B["Rate limit (per IP / token / misses)"]
  B --> C{"Enabled calendar_feeds row?"}
  C -->|no| D["404"]
  C -->|yes| E["feedWindow: past 30 d, future 180 d (overridable)"]
  E --> F["loadFeedItems: events + interruptions in window; open tasks always, closed tasks in window"]
  F --> G{"Any query error?"}
  G -->|yes| H["503"]
  G -->|no| I["deriveEventEnds with feed time_zone"]
  I --> J["scheduleToICS: UTC, REFRESH-INTERVAL 15m, ETag/304"]
  J --> K["200 text/calendar"]
```

- Personal feed ignores traffic lights, the owner prefix, and event merging and includes full notes — for the owner's own devices only. Recurring calendar entries are published as `RRULE` masters; shared feeds expand recurring entries within the feed window before redaction so each occurrence respects its day light. Calendar entries publish `VEVENT` all-day/multi-day spans, `LOCATION` and `RRULE`; timeline logs/interruptions keep derived blocks.
- Feed window: default past 30 days / future 180 days; `?past=` and `?future=` override (max 365 / 730). Open tasks are always included.
- Times are always UTC (`...Z`) so subscribers in any zone see correct times.
- `DTSTAMP` comes from each row's `updated_at`, keeping output stable between polls.
- Rate limits live in memory per server instance (`token-endpoint.ts`): 120/IP, 60/token, 20 misses/IP per 10 min. Logs contain a short SHA-256 token fingerprint, never the token.

## 8. One-off & single-item exports

```mermaid
flowchart LR
  A["Timeline event / interruption"] --> B["buildICS: single VEVENT .ics download"]
  C["Task row"] --> D["buildVTodo: single VTODO .ics"]
  E["Tasks page: Export visible"] --> F["buildVTodoCalendar for filtered tasks"]
  G["Schedule page: Send a schedule"] --> H["applyPrivacy"] --> I[".ics download or text/Markdown copy"]
  J["Dashboard UpcomingCard: Copy as text"] --> K["scheduleToText, unredacted own view"]
```

## 9. Tasks, quick-add and VTODO round trip

```mermaid
flowchart TD
  A["Quick-add text: due:fri@14 start:tmr !high +Work"] --> B["parseQuickTask (scheduleFields.ts)"]
  B --> C{"Recognised tokens?"}
  C -->|unknown tokens| D["Flag + keep in title"]
  C -->|parsed| E["insertTask: maps to titles, due/start ISO + all-day, priority, task list"]
  E --> F{"Missing optional column?"}
  F -->|PGRST204 on due_all_day / privacy| G["Retry without optional columns"]
  F -->|ok| H["Task saved"]
  G --> H
  H --> I["Task list / calendar / feed"]
  H --> J["Done toggle: status COMPLETED, completed_at, percent 100, SEQUENCE++"]
  H --> K["Relevant edits bump SEQUENCE"]
  L["Import .ics/VTODO file or paste"] --> M["parseVTodos: existing UIDs skipped; RELATED-TO linked after insert"]
  M --> H
```

- Date-only fields: stored as 23:59 local for due / 00:00 local for start with `*_all_day = true`; exported as `VALUE=DATE` in the owner's zone.
- `SEQUENCE` bumps for title, notes, due/start, priority, status, percent complete.
- Overdue badge in `Nav.tsx` refreshes on navigation + every 5 minutes.
- `/tasks#scheduling` shows a scheduling reminder for open tasks that are overdue or have no due date; select them (or use **Select tasks** to pick manually) and bulk-assign a start and/or due date. Selection checkboxes only appear in select mode, so the normal row keeps its single done checkbox. Empty fields stay unchanged; each update bumps `SEQUENCE`; partial failures stay selected.
- Dashboard `UpcomingCard` and Timeline → Tasks today show a compact count + link to the reminder when tasks are overdue or missing a due date.
- **Task history** (`/tasks#history`, `TaskHistoryChart.tsx` + pure `taskHistory.ts`): SVG chart of outstanding tasks at end of each local day (line) and closes that day as stacked bars — green for successful completions (`COMPLETED`) and red for failures (`CANCELLED`), with 14d / 30d / 90d / All spans. Computed retrospectively from each task's `created_at` and close timestamp: `closedSuccess` = `COMPLETED` tasks with `completed_at` that local day (fallback `updated_at`/`created_at`); `closedFailed` = `CANCELLED` tasks whose failure update (`updated_at`, fallback `completed_at`/`created_at`) falls that day; `closed` = their sum; `outstanding` = created on/before that day and not yet closed (successfully or failed) by day end, so failed tasks stop being outstanding from their failure day. Summary and tooltips split success/failed/total; no snapshot table — deleting, resetting or re-opening tasks (and later edits shifting `updated_at` for a failed task) rewrites past days. Pure helper tests in `src/features/tasks/taskHistory.test.ts`.
- Calendar view placement (`features/calendar/calendarItems.ts`): tasks by start else due; all-day when date-only; external events by date when all-day; open timed tasks overlapping a timed external event get `conflicts` ("clashes with …").
- Quick add is available on the Dashboard card and Timeline → Tasks today; calendar view has a "+ task" slot/create dialog using the same parser.
- **Lifecycle harmonization (#29):** `src/lib/utils/lifecycle.ts` maps pure lifecycle helpers shared with goals (`StatusBadge` in `src/components/ui/StatusBadge.tsx`): task `COMPLETED`→done, `CANCELLED`→failed, overdue open (due local date before today)→carried, `IN-PROCESS`→in process, else pending. `CANCELLED` stays `STATUS:CANCELLED` in VTODO; carry-over moves `due_at` to today keeping local clock time (all-day stays 23:59); failed/reset use `taskStatusPatch` (bump `SEQUENCE`, normalize `done`/`percent_complete`/`completed_at`). Tasks deliberately have no manual order.
- **Task ↔ goal linking/conversion:** `goal_tasks` many-to-many; hooks upsert/delete owner rows; conversion copies notes (`criterion` ↔ `Done when: …`), maps statuses explicitly, sets end-of-day date-only due from `goals.date`, and copies attachments via `useAttachments.copyForEntity` → `copyAttachment` (storage objects + metadata). Goal carry-over copies task links to the new goal.
- **Directional propagation:** `propagate_goal_completion()` DB trigger runs after goal insert/status update: goal newly `done` completes linked open tasks (`COMPLETED`, 100%, `completed_at`, `SEQUENCE++`) and stamps `metrics.goal_completed_at` for linked rows; leaving `done` clears the metric stamp but does not touch tasks. Tasks/metrics never auto-update goals.

## 10. External calendar subscriptions

```mermaid
flowchart TD
  A["Add calendar: name + ICS URL"] --> B["Stored in calendar_subscriptions (RLS, server-fetched only)"]
  B --> C["Calendar view requests /api/calendar/subscriptions/events?from&to&tz"]
  C --> D["For each enabled subscription: fetch URL (10 s timeout)"]
  D --> E["parseICS(text, name, from, to, defaultTimeZone)"]
  E --> F["unfold -> props; TZID IANA/Windows/prefixed; X-WR-TIMEZONE; floating = viewer tz"]
  E --> G["all-day keeps calendar date; STATUS:CANCELLED dropped; VALARM skipped"]
  E --> H["RRULE expansion in event zone: DAILY/WEEKLY/MONTHLY/YEARLY, INTERVAL, COUNT, UNTIL, BYDAY, BYMONTHDAY, BYMONTH, BYSETPOS"]
  H --> I["minus EXDATE; RECURRENCE-ID moves/cancellations applied; per-instance UID"]
  F --> J["Returned events (window-filtered, max 1000) + last_fetched_at update"]
  G --> J
  I --> J
  J --> K{"Import choice"}
  K -->|Import as task| L["Reuse calendar UID (idempotent insert)"]
  K -->|Import as event| M["Skip same title + same time; store note 'Imported from: name'"]
```

Not supported in the parser: `BYWEEKNO`, `BYYEARDAY`, `BYHOUR`/`BYMINUTE`, `RDATE`; no two-way CalDAV sync. External calendars are read-only overlays.

## 11. Other features

### Timeline, tags and heatmap

- One textarea: **Enter** = timeline-log event, **Ctrl/Cmd+Enter** = interruption, **Shift+Enter** = newline. `#hashtags` on an event create/attach tags. The Timeline feed queries `events.kind = 'log'` only, so appointments and key dates stay on Calendar (but can be converted to log from the event editor).
- Range presets live once in the Timeline header (today, yesterday, last 7, last 30, lifetime, custom) and apply to the Feed and Heatmap tabs; the Metrics tab has its own chart range (7d/30d/90d/all).
- Tags have optional categories; filter by tag; attach/detach existing tags on an event; **Move to task** converts the event (preserving schedule, notes, privacy and attachments) and removes it; the event editor edits category/dates/location/recurrence/privacy/notes.
- Heatmap and Dashboard timeline also query `kind = 'log'`; event `.ics` export from Timeline includes explicit end/all-day, location and recurrence.
- Heatmap rows = tags, columns = time buckets. Two measures: **Events** (event count) and **Characters** (title + notes length per event, a writing-density proxy); intensity scales to the active measure.
- Metrics can be logged from the Timeline; Metrics tab draws series + regression line and exports CSV (single metric or all metrics by day, UTF-8 BOM for Excel).

### Goals

- Daily checklist with `done when…` criterion and notes; statuses pending/done/failed/carried; carry-over moves unfinished goals to the next day; failed/carried show reset.
- **Manual order (#31):** goals are ordered by `position` inside each date and grouped by day when a multi-day range is selected. Drag the ⠿ handle (pointer events cover mouse/pen/touch; live drop indicator), use ↑/↓ buttons, or focus a row and press Alt+↑/Alt+↓; moves announce the new position via an `aria-live` region and keep focus on the moved row.
- Reorder is optimistic in `useGoals.reorderGoal` (pure helpers in `src/features/goals/order.ts`); it persists via the atomic security-invoker RPC `reorder_goals(p_date, p_ids)` which rejects duplicates, missing/extra goals, wrong dates and foreign rows, then rolls back local state and shows an error on failure. Add/carry-over ask the server for `max(position)+1` on that date.
- **Tasks ↔ goals (#29):** goal rows list linked tasks with the shared lifecycle badge and provide link/unlink controls plus **Convert to task** (linked task with notes + `Done when: <criterion>`, date-only due at end of day, persisted status mapped, attachments copied). Goal completion completes linked open tasks and stamps linked metric observations through the DB trigger; resetting clears the metric stamp but leaves tasks alone. Carry-over copies task links. Goals stay private to `/goals` + JSON/ZIP export — excluded from calendar, share links, feeds and `.ics` exports.
- Dashboard shows done/total for the selected range.

### Commitments

```mermaid
flowchart TD
  A["Commitment: time_allocation or objective"] --> B["time_allocation"]
  A --> C["objective"]
  B --> D["Target hours + tag; hours come from tagged events' distinct local hour bins (10:44 -> 10:00-11:00)"]
  D --> E["Period progress vs target; history snapshots + revisions panel"]
  C --> F["Target metric + range or target value"]
  F --> G["Compare latest metric + review date / needs review"]
```

### Data export JSON (`/api/export/[token]`)

```mermaid
flowchart LR
  A["Data page: create / rotate export token"] --> B["GET /api/export/TOKEN?days=&datasets="]
  B --> C["Rate limit + lookup export_tokens"]
  C --> D["Select allowed datasets via service role"]
  D --> E["Each query scoped to token owner (event_tags via events join)"]
  E --> F["JSON {schema: cst.export.v1, generated_at, filters, counts, data}"]
```

Included datasets: goals, goal_tasks, events, interruptions, metrics, tasks, `task_executions`, tags, event_tags, metric_definitions, commitments, commitment_history, commitment_revisions, day_privacy, attachments (metadata only). Share links, automation tokens/token hashes and telemetry tables (`telemetry_events`, `user_settings`) are never exported.

`?format=zip` streams a ZIP containing `contextswitchtracker.json` plus attachment originals under `attachments/<tasks|events|goals>/<entity-id>/<attachment-id>-<name>`. Originals are bundled untouched by default; `?strip_exif=1` strips image EXIF/GPS server-side with `sharp` (PDFs unchanged; GIF stays animated). `?datasets=...` narrows both the manifest and the bundled files; unreadable/missing files are listed in `ATTACHMENT_ERRORS.txt` and logged. Share tokens never authorize the export route.

## 11a. Attachments / photo storage (`tasks`, `timeline`, `goals`, `/data`)

Live 2026-12-20; details in [ATTACHMENTS.md](ATTACHMENTS.md). Migrations `20261220020000_attachments.sql` + `20261220030000_share_attachments.sql` applied.

```mermaid
flowchart LR
  U["Browser (signed-in user)"] -->|"1. upload original + EXIF-stripped derivatives"| S["Private Storage bucket 'attachments'"]
  U -->|"2. insert metadata row (owner RLS + entity ownership check)"| DB[("public.attachments")]
  U -->|"3. createSignedUrls (5 min TTL)"| S
  S -->|"short-lived signed URL"| U
  U -->|"delete: remove objects then metadata"| S
  U -->|"entity delete: removeForEntity first"| DB
  X["Script / archive client"] -->|"GET /api/export/TOKEN?format=zip[&strip_exif=1]"| E["Export route (service role)"]
  E --> S
  E --> DB
  R["Share-link recipient (ICS + ATTACH)"] -->|"GET /api/calendar/share/TOKEN/attachments/ID"| A["Share attachment route (service role)"]
  A --> S
  A --> DB
```

- Bucket is private (no public URLs), 10 MiB/file, JPEG/PNG/WebP/GIF/PDF. Storage RLS only allows objects under `auth.uid()/...`; `attachments` RLS is owner-only with linked entity ownership on insert.
- Originals are stored untouched (EXIF/GPS preserved for archival). Browser generates 320px thumbnail + 2048px display WebP/JPEG derivatives (EXIF stripped); GIFs keep original only. 500 MB per-user soft quota (originals + derivatives), warning at 80%.
- UI: reusable `AttachmentSection` on task/event/goal rows + edit forms, `StagedFilesPicker` for new rows, lightbox with download/delete, drag/drop/paste/camera; `/data` usage card + delete-all.
- Archive: `/api/export/[token]` JSON includes `attachments` metadata; `?format=zip` streams manifest + files (`?strip_exif=1` strips image metadata, default keeps originals untouched). Data page exposes an EXIF/GPS checkbox and download link.
- Share links: `calendar_shares.include_exif` defaults false. Share ICS carries `ATTACH;FMTTYPE=...:<url>` only for items that are `full` after link × day × task lights; the download route re-checks link enabled + current item transparency on every request (so redaction/disable takes effect immediately), strips image EXIF/GPS unless opted in, passes PDFs unchanged, and is rate-limited separately. Goals, personal feed and one-off exports carry no attachment links.
- Operator cleanup: `npm run cleanup:attachments` (dry run) / `-- --apply` / `-- --user <uuid> --apply` reconciles orphan objects and broken metadata rows using the service-role key from the server environment.
- Telemetry stays counts-only; public token/share routes are not tracked.

## 11b. Optional telemetry (`/usage`, `/data#telemetry`)

Implemented #13–#15; migration `20261219150000_telemetry.sql`; details in [TELEMETRY.md](TELEMETRY.md).

```mermaid
flowchart LR
  A["View/action calls track('feature.name')"] --> B{"user_settings.telemetry_enabled?"}
  B -->|no| C["No-op"]
  B -->|yes| D["Coalesce (day|feature) count in memory + localStorage"]
  D --> E["Flush on visibilitychange/pagehide/60s"]
  E --> F["RPC increment_telemetry_event (owner RLS)"]
  F --> G[("telemetry_events PK (user_id, feature, day)")]
  G --> H["/usage: Hot/Warm/Languishing/Retired buckets"]
```

Only feature names, local dates and counts leave the page; no content, tokens, IPs or third-party scripts. Public token routes and share-link/feed recipients are never tracked.

## 11c. Execution tracking & stacked delegations (#33, #35)

Migrations `20261226190000_task_executions.sql` + `20261226191000_task_executions_policy_fix.sql` (live). Pure helpers in `src/lib/utils/executions.ts` (unit-tested: durations, union/wall-clock, own vs delegated totals, tree build/lineage, lane layout/window).

```mermaid
flowchart TD
  A["Task row (/tasks): TaskExecutionPanel"] -->|manual start/log/stop/edit/delete with owner RLS| DB[("task_executions tree")]
  R["Shell / scheduler / remote AI runner"] -->|"POST /api/executions/start (Bearer automation token; external_id idempotency)"| H["Token auth (SHA-256 lookup, rate limits)"]
  H --> DB
  R -->|"POST /api/executions/finish"| H
  DB --> S["summarizeExecutions: own vs delegated, summed durations vs wall-clock union"]
  DB --> T["DelegationsView (Timeline tab): actor lanes top-to-bottom, owner lane first, parent→child connectors + lineage/mobile list"]
  DB --> X["GET /api/export/token: task_executions dataset (owner-only)"]
  T -.->|never| SH["Share links / personal feed / ICS text exports"]
```

- `task_executions`: `user_id`, `task_id`, optional `parent_execution_id` (same user + same task via `validate_task_execution` trigger; no cross-task/self-child/cycles), `origin` (`internal` = self-initiated, `external_request` = requested by someone above me such as a boss/manager/parent, `delegation` = child run), `actor_type` (`self`, `machine`, `person`), `actor_label`, `started_at`, `ended_at`, derived duration, `status` (`running/completed/failed/cancelled`), `source` (`manual/api/cli`), `external_id` (unique per user, idempotency), `note`. Interval/status/origin constraints enforce consistent rows; deleting parent or task cascades descendants.
- `automation_tokens`: one row per runner token label; only SHA-256 `token_hash` stored (raw token generated in browser, shown once), `enabled`, `rotated_at`, `last_used_at`; owner-only RLS. Never log tokens, bodies or notes; labels/notes must not contain secrets/outputs.
- UI: per-task elapsed/summary line (own, delegated, wall-clock, running count), expandable run tree with **Start own time**, **Start delegated time** (delegated form centred on actor/label), **+ Log / start a run**, stop/fail/cancel, edit and delete; `/tasks` has an Automation API card. `CalendarView` mounts `useExecutions` too and embeds `TaskExecutionPanel` inline on Agenda task rows plus expanded in `TaskQuickEdit` (Agenda and Week views); `TaskQuickEdit` accepts a `timeTracker` slot. `UpcomingTaskList` accepts an optional `renderTaskTime` slot used by `UpcomingCard` (Dashboard) and `TodayTasksPanel` (Timeline → Tasks today). Shared grouping helper: `src/features/executions/group.ts`. Timeline → Delegations is read-only with actor-type/running/text filters, range presets, block detail card, lineage highlight, and keyboard/mobile list fallback.
- Privacy: owner RLS only; excluded from share links/feeds/ICS/one-off exports; included in owner JSON/ZIP export as `task_executions` (token hashes excluded). Telemetry counts action names only.

## 12. Not yet built / known gaps

- Read-only web page for share links.
- Persisted UID for imported external events (needs a column); two-way CalDAV sync; remaining RRULE parts.
- Goals as VTODO with CST extensions (#9, future).
- Commitments' time allocation still uses hour bins rather than derived event durations.
- User guides & training docs (flowchart-backed how-to guides so new features don't overwhelm users) — first daily-export recipe live at `/guide#export-today` + [USER_GUIDES.md](USER_GUIDES.md) (#32); broader guide set tracked in GitHub issue #17.
- Operator-level telemetry analytics across opted-in users (aggregate counts/trends only, server-side; never per-user rows) — tracked in GitHub issue #18.
- Attachments / photo storage — live (private bucket + owner RLS + signed URLs; tasks/events/goals UI; `/data` usage; ZIP archive with EXIF toggle; token-gated share-link attachments with per-link EXIF toggle; orphan cleanup script) per [ATTACHMENTS.md](ATTACHMENTS.md) and GitHub issue #22. Pending: manual browser/iPhone HEIC pass; full user guide tracked in #17.
- No pending migrations: calendar privacy, task scheduling, telemetry (`20261219150000_telemetry.sql`), attachments (`20261220020000_attachments.sql`, `20261220030000_share_attachments.sql`), `reorder_goals` (`20261225010000_reorder_goals.sql`), goal/task links (`20261225130000_goal_task_links.sql`), execution tracking (`20261226190000_task_executions.sql`, `20261226191000_task_executions_policy_fix.sql`) and calendar entries (`20261228220000_calendar_entries.sql`) are live; telemetry RLS verified 2026-12-19, attachments RLS verified 2026-12-20 (29/29), phase 5/6 integration 72/72, goals reorder RPC verified 2026-12-25 (20/20), goal/task link RLS + propagation verified 2026-12-25 (27/27), execution RLS/triggers 11/11 and execution HTTP API 11/11 verified 2026-12-26 (temp users cleaned up).

## 13. Source map

| Area | Where |
|---|---|
| Routes/pages | `src/app/(app)/*`, `src/app/api/*` |
| Shared UI | `src/components/ui/*`, `src/components/layout/Nav.tsx` |
| Calendar feature | `src/features/calendar/*` |
| Tasks feature | `src/features/tasks/*` (`scheduleFields.ts` quick-add, `api.ts` insert/completion, `useTasks` goal linking/lifecycle) |
| Executions (#33/#35) | `src/features/executions/*` (`useExecutions`, `TaskExecutionPanel`, `AutomationTokensCard`, `DelegationsView`), `src/lib/utils/executions.ts` + test, `src/lib/server/execution-api.ts`, `src/app/api/executions/{start,finish}/route.ts`, `supabase/migrations/{20261226190000_task_executions,20261226191000_task_executions_policy_fix}.sql` |
| Lifecycle / links | `src/lib/utils/lifecycle.ts`, `src/components/ui/StatusBadge.tsx`, `src/features/goals/hooks/useGoals.ts` (`linkGoalToTask`, `convertGoalToTask`), `src/features/attachments/api.ts` (`copyAttachment`) |
| Timeline/metrics/heatmap | `src/features/timeline/*`, `src/features/metrics/*`, `src/features/tags/*` |
| Goals / commitments / interruptions | `src/features/{goals,commitments,interruptions}/*` |
| Dashboard / export | `src/features/dashboard/*`, `src/features/export/*`, `src/features/calendar/components/TodayExport.tsx`, `src/features/calendar/todayExport.ts`, `src/app/(app)/guide/page.tsx` |
| Telemetry | `src/features/telemetry/*`, `src/lib/telemetry/*` (catalogue, queue, summary), `supabase/migrations/20261219150000_telemetry.sql` |
| Attachments | `src/features/attachments/*` (lib, image derivatives, api, hook, AttachmentSection/StagedFilesPicker/AttachmentUsageCard), `src/lib/server/{attachment-files,share-attachments,zip}.ts`, `src/app/api/calendar/share/[token]/attachments/[id]/route.ts`, `scripts/cleanup-orphan-attachments.mjs`, `supabase/migrations/{20261220020000_attachments,20261220030000_share_attachments}.sql` |
| Schedule + ICS model | `src/lib/utils/schedule.ts`, `ical.ts`, `vtodo.ts`, `ics.ts`, `ics-parse.ts`, `calendarConversion.ts`; calendar entry editor/API in `src/features/calendar/{api.ts,components/EventQuickEdit.tsx,components/NewTaskAt.tsx}`; migration `20261228220000_calendar_entries.sql` |
| Server-only helpers | `src/lib/server/calendar-feed.ts`, `share-attachments.ts`, `attachment-files.ts`, `zip.ts`, `token-endpoint.ts`, `src/lib/supabase/admin.ts` |
| Migrations | `supabase/migrations/*.sql` |
| Tests | `src/features/goals/order.test.ts`, `src/features/calendar/todayExport.test.ts`, `src/features/calendar/calendarEntries.test.ts`, `src/features/tasks/taskHistory.test.ts`, `src/lib/utils/lifecycle.test.ts`, `src/lib/utils/executions.test.ts` (`JITI_ALIAS='{"@/":"<repo>/src/"}' npx jiti <file>`) + ad-hoc jiti scripts; lint/typecheck/build via npm scripts |
