# User guides

Click-by-click recipes for common CST tasks. The same guide is available in the app at **Guide** (`/guide`). More guides are planned in GitHub issue #17.

## Add calendar entries and change their category

Use this for appointments and key dates (renewals, deadlines) that belong on the Calendar without cluttering the Timeline, and to convert historical tasks into Calendar entries or events into Tasks without losing provenance or history.

### Create an appointment or key date

1. Open **Calendar** (`/calendar`) and click **+ Task**, **+ Appointment** or **+ Key date** in the header, or click a day/slot's **+ new** / **+ task** area. In the form choose the category (**Task**, **Appointment** or **Key date**).
2. For an appointment/key date enter the title, pick its privacy light (**Shared as**), choose **All day** or a start/end date+time (an all-day end date is inclusive and spans multiple days), optionally add a **Location**, a repeat (**Daily / Weekly / Monthly / Yearly**) and notes. Recurring entries appear on every occurrence in the visible range.
3. Click **Add**. Tasks keep the quick-add syntax (`!high`, `due:fri`) and the slot's date/time.
4. Click any event on Agenda or Week to open its editor: change category (**Timeline log / Appointment / Key date**), title, privacy, all-day/dates, location, recurrence, notes, attachments, delete it or **Create linked task**. Editing/deleting/converting a recurring occurrence updates the whole series (the editor notes this).

### What each category affects

- **Timeline log** events appear on Timeline, Heatmap, Dashboard timeline, Delegations context and tag time logs, as well as Calendar.
- **Appointment** and **Key date** entries appear on Calendar, share links, feeds, `.ics` and text exports, but **not** in Timeline or Heatmap. Key dates are marked in the editor/cards; appointments and key dates have distinct colours.
- **Privacy:** each event has its own traffic light. Share links and exports use the least transparent of link × day light(s) × event light; yellow/red strips category, location, recurrence and attachment links. A red/yellow day inside a multi-day span (or a recurring occurrence's day) also caps that entry.
- **Feed/export details:** all-day/multi-day events export as `VALUE=DATE` with an exclusive `DTEND`, timed events keep their explicit end, locations export as `LOCATION`, and recurrence exports as `RRULE` in the personal feed. Share links expand recurring entries within the feed window so every occurrence is privacy-checked. Archived tasks are omitted from feeds/shares/exports; linked task ↔ event pairs coalesce to one logical item.

### Convert between tasks and events (non-destructive)

1. **Task → event (incl. historical tasks):** on **Tasks** (`/tasks`), click **Convert to event** on any task row — open, or under **Done / failed**. CST creates a linked calendar appointment preserving title, notes, dates (date-only becomes all-day) and privacy, copies attachments, and **archives** the task (`archived_at`) instead of deleting it. Undated historical tasks use `completed_at`, else `created_at`, else now. The task stays restorable with its outcome history under **Outcomes & capacity**.
2. **Event → task:** in the Calendar or Timeline editor click **Create linked task**. CST creates a task preserving title, notes, schedule (all-day/multi-day spans become start+due all-day; single-day all-day becomes date-only due) and privacy, copies attachments, suggests a task list from the event's tags via the inferred category ↔ tag mapping, and **keeps the event, tags and attachments** as evidence.
3. **Provenance & coalescing:** conversions persist links both ways (`events.source_task_id` / `tasks.source_event_id`). Calendar, feeds, shares and exports show a linked pair as one logical item; task lifecycle milestones (created → started → completed/failed) render inline on the Calendar item instead of creating duplicate timeline rows. Timeline entries promoted from tasks show a linked-task badge.
4. **Change event category:** click the event in Calendar, then change **Entry category** between **Timeline log**, **Appointment** and **Key date** and save. Moving it to **Timeline log** makes it appear in Timeline/Heatmap; moving a log to Appointment/Key date moves it out of Timeline while keeping it on Calendar.
5. You can also open a task from Calendar and click **Convert to event** there; event → task is available from the Calendar and Timeline event editors.

## Outcomes, capacity and archived tasks

Use this to review durable success/failure history, capture optional closure/learning notes, and restore or hard-delete archived tasks.

1. Open **Outcomes & capacity** (`/outcomes`) from the nav bar or the Task history chart link.
2. **Durable outcomes:** completing or failing a task records an append-only `task_outcomes` row with explicit `closed_at` and outcome (**success** / **failed**). Re-opening, editing or archiving a task never erases past closures; Task history on `/tasks` reads closes from this ledger and Calendar task items render inline lifecycle milestones (created → started → completed/failed).
3. **Optional closure notes:** on a closed task (Tasks page or Outcomes) enter an outcome/learning note and click **Save note**. Notes are optional task-outcome metadata — never required to close, never an automatic Timeline entry. They sync to the latest outcome row.
4. **Record as Timeline evidence:** on an outcome row click **Record as Timeline evidence**, edit the title/notes if desired, then **Record evidence**. This explicitly creates a `kind='log'` Timeline event at the outcome's `closed_at`, with privacy following the task and inferred list tags attached.
5. **Inferred category ↔ tag rollups:** the lower section maps task lists to timeline tags from normalized name/category overlap and linked task→event provenance, and rolls outcomes up by tag as secondary context. No manual matrix editor.
6. **Archived & converted tasks:** tasks converted to events are listed here with provenance links. Click **Restore to active** to return one to active lists (storage kept). Click **Hard delete…** then confirm to permanently remove the task, attachments and outcome history — archive is not delete.
7. **Privacy/share behavior:** archived tasks are excluded from shared/exported schedules and their attachment downloads fail closed; yellow/red shares/exports strip outcome/provenance metadata (`closed_at`, `outcome_note`, `source_event_id`, `source_task_id`), and the personal feed windows closed tasks by `closed_at`.


## Link tasks and daily goals

Use this when a promise/responsibility (task) supports a daily hypothesis (goal), or when the same item belongs on both lists. Tasks and goals stay separate tables, but they can be linked many-to-many and converted both ways.

### What each list is for

- **Tasks** (`/tasks`) = promises (to yourself or others) or responsibilities. They keep the CalDAV/VTODO shape (`UID`, `STATUS`, `PRIORITY`, dates, lists) and have no manual drag ordering — lists/taxonomy are primary.
- **Goals** (`/goals`) = today's falsifiable agenda hypotheses (`done when…` criterion). They can fail if impossible or carry over if unfinished at the end of the day; they stay private to `/goals` + data export (never in calendar, share links, feeds or `.ics`).

### Link an existing task and goal

1. On **Tasks** (`/tasks`), click **+ Link goal** on a task row. Type in the searchable picker to filter goals by title or date, then pick one (or press Enter for the first match). Repeat to link the task to more than one logical goal; linked goals appear as truncated chips.
2. Or on **Goals** (`/goals`), open a goal row's **Linked tasks** box and click **+ Link task**. Search by title and pick a task; linked tasks show as truncated chips.
3. Remove a link with the **×** chip on Tasks or **unlink** on a goal row. Links are saved in `goal_tasks` (owner-only RLS) and survive only while both items exist.
4. **Carried-over goals stay one logical goal.** Each carry-over creates a new dated version snapshot (`goals.lineage_id`) so changes in title, criterion or notes remain in history, but the Goals page shows only one collapsed card at the latest visible version with an expandable **Goal history** of earlier snapshots. Task links belong to the logical goal and move to the new version once: a task shows a single `goal:` chip (with `carried N×` when carried) and the goal picker offers one entry per lineage. Unlinking removes the link across the whole lineage.

### Convert between a task and a goal

1. **Task → goal:** on a task row click **Convert to today's goal**. CST creates a new goal dated today (notes copied, status mapped: completed→done, cancelled→failed, open→pending), links it to the task, and copies the task's attachments.
2. **Goal → task:** on a goal row click **Convert to task**. CST creates a CalDAV task with the goal's notes plus `Done when: <criterion>`, a date-only due at the end of the goal's date, mapped status (done→completed, failed→cancelled, pending/carried→needs action), copies attachments, and links the task back.
3. The original item is kept; edit or delete it separately if you no longer need it.

### Task carry-over and failure

1. Open tasks whose due date is before today's local date show the shared **carried** badge and appear in **Carried over from previous days**.
2. Click **Carry over** on a row (or **Carry over all to today**) to move its due date to today at the same time; date-only tasks stay end-of-day.
3. Click **Failed** to mark it failed (`STATUS:CANCELLED` in VTODO/ICS) or **Reset** to return it to `NEEDS-ACTION`. Completed/failed tasks live under **Done / failed** and can be reset from there.

### One-way completion propagation

1. Marking a goal **done** automatically completes its linked open tasks (cancelled/already-completed tasks are left alone) and stamps `goal_completed_at` on linked metric observations without inventing values.
2. Resetting that goal clears the metric completion stamp, but **does not** re-open tasks.
3. Completing tasks or logging metrics never changes a goal's status automatically — goals require your own assessment against the `done when…` criterion.
4. Completing any version of a carried-over goal resolves the whole logical lineage, so tasks linked to the current tip complete normally; links are never repeated per carried day.

## Day load and clutter management

Use this when upcoming days feel packed with starting tasks, ongoing work, deadlines and calendar events — and you want to see intensity and explicitly push or split overloaded clusters without silently rewriting schedules.

1. Open **Load** (`/load`) from the nav bar and choose a horizon: **14d**, **30d**, **60d**, **90d**, **180d**, **365d**, or enter any custom length up to 730 days and click **Set**.
2. Each day card shows a score and level from open, non-archived tasks (a task counts once on a day it **starts**, is **due**, or is **ongoing** — `IN-PROCESS` with the day between its start and due) plus calendar **appointments/key dates**. Pending tasks with a wide start→due window count only on their start and due days, not every day in between; timeline log entries are activity evidence and do not count. Linked task ↔ event pairs are coalesced. Defaults: **calm 0–2**, **busy 3–4**, **cluttered 5+**. Breakdowns show starts / ongoing / due / events and blocked counts; blocked tasks show their hard prerequisite. Completed/cancelled/archived tasks are excluded.
3. Contiguous busy/cluttered days form **Clusters**. Cluster cards offer **Push cluster +1d** and **Split peak day**. Individual day cards offer **Push +1d** (shift anchored tasks and that day's events one day later), **Next calm day** (shift to the next day below the busy threshold), and **Split** (spread movable tasks and events onto later days with room until the day is at or below the busy threshold). Anchored tasks are open tasks starting or due that day (a pending task due that day with an earlier start also moves, shifting both dates later). Events move by their stored start/end; a recurring entry shifts its whole series (the preview warns about this).
4. Nothing moves until you confirm. Every action opens a **preview** listing each task/event move (old → new day, shift amount, reason: `push`, `split`, or `dependency · after “…”`), the before → after intensity of affected days, and any warnings. Every move can be overridden before applying: edit its target date to move it **earlier or later** (hard dependencies are still re-cascaded so precedence holds), click **Keep original** to skip that move, or **Reset edits** to return to the suggestion. Click **Discard**/**Cancel** or **Apply N move(s)**. Applying updates only task `dtstart_at`/`due_at` (bumping VTODO `SEQUENCE`) and calendar-event `occurred_at`/`ends_at` — statuses, outcomes, notes, links and history stay untouched.
5. **Dependency-aware:** when a moved prerequisite now finishes after a hard dependent would start or finish, that open hard dependent cascades later automatically so precedence holds, and the preview labels it. Hard dependents that are completed/archived are untouched; waived edges are ignored. Soft dependencies only warn. Ongoing `IN-PROCESS` spans (and in-process tasks already spanning into a due day) stay put because moving them cannot reduce that day; split warnings break down remaining events/ongoing/in-process-due load, how many movable items did not fit within the horizon (pick a longer horizon), and any item landing beyond the horizon.

## Task dependencies (precedence, waiting for, blocking)

Use dependencies when one task cannot be considered ready until another task has successfully finished. Precedence is separate from decomposition (`tasks.parent_id`) and goal alignment (`goal_tasks`).

1. On **Tasks** (`/tasks`), open a task row's **Dependencies** panel. Click **+ Waiting for** to add a prerequisite that must finish first, or **+ Blocks** to add another task that waits on this one.
2. Choose **hard** (default) or **soft** before adding: hard gates derived **blocked** / **ready** state; soft is advisory. Each edge also supports an optional note, hard/soft switching, **waive** / **restore**, and **unlink**. Self-dependencies and cycles are rejected in the UI and by the database trigger; edges are owner-only RLS.
3. **Blocked vs ready:** blocked/ready is derived, never a non-standard VTODO status. A task is blocked while an active hard prerequisite is not successfully `COMPLETED`. Only a non-archived `COMPLETED` task satisfies a hard dependency; failed/cancelled (`STATUS:CANCELLED`) and archived/missing prerequisites do not silently satisfy it — waive/unlink explicitly or restore the prerequisite. Task badges show blocked/waiting/ready/blocks counts, and the readiness filter next to the list filter can show only ready or blocked tasks.
4. **Delegation visibility:** dependency rows show actor labels from the execution ledger when the prerequisite or dependent is running under (or has) a person/machine delegation.
5. **After-the-fact discovery:** adding an edge never rewrites dates, `closed_at`, outcomes or timeline history. Instead, advisory warnings suggest rescheduling or delegating when the prerequisite is due later, unscheduled, failed or archived. You apply changes explicitly.
6. **Standards export/import:** exports use RFC 5545/RFC 9253 `RELATED-TO` only: the blocked task carries `RELATED-TO;RELTYPE=DEPENDS-ON:<prerequisite UID>`; hard precedence also puts `RELATED-TO;RELTYPE=FINISHTOSTART:<blocked UID>` on the prerequisite (predecessor → successor direction). Existing `RELATED-TO;RELTYPE=PARENT` subtask handling stays unchanged. Import resolves both directions after all VTODOs exist: `DEPENDS-ON` → soft edge, `FINISHTOSTART` → hard edge (hard wins if both describe the same pair; cycles skipped).
7. **Privacy/export:** feeds and full share links project relations only between included fully visible tasks; yellow/red redacted items strip dependency metadata and relations with a redacted endpoint are omitted. The owner JSON/ZIP export includes the `task_dependencies` dataset.

## Track own, machine and delegated task time

Use this to keep your own working time separate from time spent by scripts, remote runners or other people on a task — and to see how a request was delegated.

### Log or start a run by hand

1. Open **Tasks** (`/tasks`). Each task row shows a compact **Time:** summary: own time, delegated time and wall-clock time. The same controls are available on **Calendar** (`/calendar`) — inline on Agenda task rows and expanded inside the task editor for Agenda/Week — plus the Dashboard **Tasks: overdue & next 7 days** card and Timeline → **Tasks today** sidebar.
2. Click **Track time** (or **Runs (n)**). Use **Start own time** for an immediate own-working-block timer (actor = Me, root only), or **Start delegated time** to open the delegated form ready to start now (Actor defaults to Machine). Use **+ Log / start a run** for any custom or past run.
3. In the run form pick the actor (`Machine`, `Person`, or `Me (own time)`), an optional label (for example `local-sh`, `remote-ai`, or a person's name — no contacts system needed), and optionally a **Parent delegation** to make this run a child of an existing run on the same task. For root runs, **Initiated by** is either **Self-initiated** (you started it yourself) or **Requested by someone above me** (a boss, manager, parent, etc. asked you). Leave **End** empty to start a live timer; enter Start and End to log a completed run (choose Completed/Failed/Cancelled). Never put commands, prompts, outputs, env vars or secrets in labels/notes — only timing metadata is stored.
4. Running rows show **stop ✓ / fail / cancel** buttons. Use **edit** to fix label, note, start/end or status, and **delete** to remove a run (deleting a parent also removes its nested delegations).

### Feed runs from scripts and remote runners

1. On **Tasks**, expand **Automation API & tokens** and create a token labelled for the runner (for example `laptop` or `remote-ai`). Copy the token immediately — it is shown once; only its SHA-256 hash is stored.
2. Store it in the runner's environment (for example `export CST_TOKEN=...`, never in the repo or logs). Start a run and finish it:

```bash
# Start (task_id or task_uid). external_id makes retries idempotent.
curl -s -X POST "$APP_URL/api/executions/start" \
  -H "Authorization: Bearer $CST_TOKEN" -H "Content-Type: application/json" \
  -d '{"task_id":"<task-uuid>","actor_label":"remote-ai","external_id":"job-123"}'

# Finish by execution_id or start external_id; status completed|failed|cancelled
curl -s -X POST "$APP_URL/api/executions/finish" \
  -H "Authorization: Bearer $CST_TOKEN" -H "Content-Type: application/json" \
  -d '{"execution_id":"<run-uuid>","status":"completed"}'
```

3. To nest a child delegation, pass `"parent_execution_id":"<parent-run-uuid>"` on the child start and set `CST_PARENT_EXECUTION_ID` for nested shell steps. Timestamps must be ISO-8601 with a timezone; use `started_at`/`ended_at` for past runs. Rotate or delete tokens on the Tasks page if one leaks; disabling pauses it immediately.

### See the stacked delegation timeline

Open **Timeline** (`/timeline`) → **Delegations** tab. Read-only lanes run top-to-bottom: the owner lane first (own time plus existing events/interruptions as context), then machine/person lanes grouped by label and ordered by delegation depth. Parent→child runs are connected; selecting a block highlights its lineage and shows task, times, status, origin, source and note. Filter by actor type, running only, or text; the range uses the Timeline presets. On a phone or with the keyboard, open **List view** for a selectable linear list.

### Privacy and troubleshooting

- Executions are owner-only (RLS), included in the owner JSON/ZIP data export as `task_executions`, and never appear in share links, personal feeds, ICS downloads or text exports. Automation token hashes are never exported.
- **"invalid token" / 401:** check the token label is still enabled and not rotated; tokens are bearer secrets.
- **"parent execution belongs to another task":** a child run must link to a run on the same task and account.
- **"End time must be after start time":** leave End empty while a run is live, or fix `ended_at`/`started_at`.
- **Task/API schema error:** run `supabase db push` to apply the `20261226190000_task_executions.sql` + policy-fix migration. Manual checks on the Tasks and Delegations views should be done in a real browser (and phone for the list fallback).

## Export just today's or tomorrow's events & tasks

Use this when you want today's or tomorrow's schedule in a calendar app, an email, or a chat message — without subscribing to your whole feed. **Export tomorrow** is handy the night before to set up tomorrow's events.

### Option 1 — Download today or tomorrow as an `.ics` file (1 click)

1. On **Today** (`/`), **Calendar** (`/calendar`), **Tasks** (`/tasks`) or **Timeline** (`/timeline`), find the shared **traffic light** and the **Export today (.ics)** / **Export tomorrow (.ics)** shortcuts in the header. Pick how much detail to export:
   - green = full (title + notes, the default; very long descriptions over 30 words are cut to 25 words + `…`),
   - yellow = partial (shortened title — over 10 words cut to 8 + `…` — plus a description excerpt of 25 words; close events merge),
   - red = `Busy` blocks only (close events merge into one `Busy` block).
2. Every export prefixes titles with your **Sharing identity** name (for example `Ahmet: Morning review` or `Ahmet: Busy`).
3. Click **Export today (.ics)** or **Export tomorrow (.ics)**. Your browser downloads `cst-today-YYYY-MM-DD.ics` or `cst-tomorrow-YYYY-MM-DD.ics`.
4. Open the file in Apple Calendar / Google Calendar / Outlook, or attach it to an email or calendar invite. Events are included as `VEVENT` blocks and tasks as `VTODO` to-dos plus a `VEVENT` mirror so calendar apps that ignore `VTODO` still show them (a tasks-only export imports fine).

What's included follows the page: on **Calendar** the one-click exports use the active **Tasks / Events / Interruptions** checkboxes (uncheck Events and External calendars for tasks only; the `▾` menu shows the active sources); elsewhere they default to events + tasks. Calendar's **Share / export** button and the menu's **Share** links carry those checkboxes to Send a schedule and new share links. External calendars are never in `.ics`/text exports.

The selected day's **day light** and each **task light** still apply on top of your choice — the least transparent light wins. For example, a green export light still turns a yellow day's items into shortened-title/excerpt items (each `▾` menu shows that day's day light). Today and tomorrow are independent: a red light on today does not redact tomorrow. Under yellow/red, tasks also drop completion status, priority, progress, sequence, source links and attachments. If that day's light or your sharing preferences cannot be loaded, that day's export is blocked rather than leaking detail.

### Option 2 — Copy today or tomorrow as text or Markdown

1. Pick the shared **traffic light** (or the picker inside a day's `▾` menu).
2. Open the **▾** next to the day you want and choose **Copy today as text** / **Copy tomorrow as text** (for chat/e-mail) or the matching **Copy … as Markdown** (for notes/tickets).
3. Paste into your message. The menu shows how many items are included and that day's day light before you copy; redaction rules are the same as for the `.ics` download.

### Option 3 — Share today or tomorrow with someone (privacy-safe)

1. Open the day's **▾** menu and click **Share today (privacy-safe)** / **Share tomorrow (privacy-safe)**, or go to **Calendar → Share / export** (`/calendar/share?preset=today#export` or `/calendar/share?preset=tomorrow#export`).
2. The **Send a schedule** range is preset to **Today** or **Tomorrow**, and source filters from Calendar carry over. Pick the recipient's transparency (green = prefixed title + notes, yellow = shortened title + description excerpt, red = `Busy` blocks).
3. Day lights and per-task/per-event lights still apply — the least transparent one wins. Descriptions are left out unless you tick **Descriptions (long ones shortened; yellow excerpt)**.
4. Click **Download .ics** or **Copy text** to send it yourself.

This is the same traffic-light model as Export today / Export tomorrow; use it when you want the extra options (sources, range, descriptions toggle, editable text) or a share link.

For a link people can subscribe to, use **Share links** on the same page (redacted live feed). The **Personal feed** is full detail (no prefix or merging) and only for your own devices.

### Set your sharing name and merge window

1. Open **Calendar → Share / export** (`/calendar/share`) and find **Sharing identity & privacy** at the top (also linked as **Sharing preferences**).
2. Edit **Your name in shared exports** (for example `Ahmet`). Every shared link, Send a schedule export and Export today / Export tomorrow title starts with `Ahmet:` at green, yellow and red.
3. Drag **Merge close events at yellow/red** between **15 and 60 minutes** (default 30). Consecutive same-day events whose starts are within that window merge into one block at yellow (`Ahmet: Title A + Title B`) and red (`Ahmet: Busy`); green exports never merge and different days stay separate.
4. Click **Save**. Preferences are stored on your account in `user_settings` (not in cookies), so share links use the same name and merge window server-side.

### Other export paths

- **Any other range:** Calendar → **Share / export** → **Send a schedule** (Today, Tomorrow, Next 7 days, This/Next week, Custom).
- **Single item:** Timeline events/interruptions have **export .ics**; Tasks has per-task **export .ics** and **Export visible (.ics)** for the current list filter.
- **Live subscription:** Calendar → Share / export → **Your personal feed** (only you) or **Share links** (privacy levels).
- **Whole archive:** Data → JSON bundle or ZIP with attachments.

### What's included in a day export?

- **Events** whose time falls on the selected day (today or tomorrow) in your browser's time zone (interruptions are off in the one-click export; include them on the Share / export page if needed). Interruptions show `[Interruption]` only at green/full, after the owner prefix.
- **Tasks** placed on the selected day: tasks that start that day, or (without a start) are due that day, including date-only tasks stored as end of day. A task whose start was an earlier day is placed on its start day and is not repeated here. Open tasks with no date and overdue tasks from earlier days are not included — they show on the Tasks page and the Dashboard's overdue section.
- **Goals** are tracked separately on the Goals page and are not part of this export (see GitHub issue #9).
- All-day/date-only dates are kept as dates in the `.ics`; timed items use UTC in the `.ics` and your local time in text output.

### Troubleshooting

- **"Nothing scheduled for today/tomorrow yet":** there are no events or tasks starting/due that day. Add one, or check that the task has a start/due date.
- **Wrong day or time:** day boundaries use your browser's current time zone. The owner time-zone setting is planned in GitHub issue #25; for now check your device clock/time zone.
- **Download doesn't start:** allow downloads for this site, or use **Copy today as text** / **Copy tomorrow as text** from that day's ▾ menu instead.
- **Export is greyed out with a traffic-light error:** that day's light or sharing preferences couldn't be loaded, so export is blocked to avoid showing more than allowed. Reload the page; if it persists, check the privacy and sharing-preferences migrations (`supabase db push`).
- **Calendar app says "No valid events were found":** fixed for new exports — scheduled tasks now include a `VEVENT` mirror alongside their `VTODO`, so Google Calendar, Apple Calendar and Outlook can import tasks-only files. Re-download the `.ics` (old VTODO-only files are rejected by calendar-only apps) and import it again. Task apps that support `VTODO` (Apple Reminders, Nextcloud Tasks, Thunderbird, etc.) still see the to-dos.
