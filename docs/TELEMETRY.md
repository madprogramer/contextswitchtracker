# Telemetry (optional, privacy-first)

Status: **implemented and live, opt-in (off by default)** — migration `20261219150000_telemetry.sql` is applied and the RLS matrix was verified against the live database on 2026-12-19. Tracked on GitHub (#12 epic, #13–#16 closed). Operator-level aggregate analytics across users is follow-up #18.

## Goal

Know which features are used often and which are languishing, so development effort goes where it matters.
This is a single-user personal app, so "analytics" means **the owner seeing their own usage** — not third-party tracking, not advertising, not per-event profiling.

## Principles

1. **Opt-in, off by default.** The switch lives on the Data page (`/data#telemetry`). Turning it off stops collection immediately and clears the local queue. The UI also offers "Delete all telemetry" (here and on `/usage`).
2. **Names, counts, days — nothing else.** Each record is `feature event name × local day × count`. No titles, notes, tags, dates of events, task text, metric values, tokens, URLs, file names, email, IP address, user agent or referrer.
3. **No third-party scripts.** No Google Analytics, Plausible, Umami or external pixels. Data stays in your Supabase project, next to your data.
4. **Owner-only.** `user_settings` and `telemetry_events` are scoped to `auth.uid()` with RLS (`select/insert/update/delete` only when `auth.uid() = user_id`) and are never exposed by share links, feeds, or the public JSON export endpoint.
5. **Only inside the app.** Share-link/feed recipients are not tracked; the existing `last_accessed_at` on share links remains the only recipient signal. No tracking on `/login` or public token routes.
6. **Cheap.** One row per `(user, feature, day)` incremented with an atomic RPC — a few dozen rows per month, not an event log. The client coalesces counts in memory + `localStorage` and flushes on visibility change / `pagehide` / every minute; failures keep the counts queued and never block the UI.
7. **Delete-friendly.** "Delete all telemetry" removes all rows for the user (RLS delete) and clears the local queue; deleting the user cascades.

## Implementation

### Storage (`supabase/migrations/20261219150000_telemetry.sql`)

```sql
create table if not exists public.user_settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  telemetry_enabled boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.telemetry_events (
  user_id uuid not null references auth.users(id) on delete cascade,
  feature text not null check (char_length(feature) between 1 and 64),
  day date not null,                      -- owner's local date (YYYY-MM-DD)
  count integer not null default 1 check (count > 0),
  first_used_at timestamptz not null default now(),
  last_used_at timestamptz not null default now(),
  primary key (user_id, feature, day)
);
```

- RLS: select/insert/update/delete only when `auth.uid() = user_id` on both tables.
- `public.increment_telemetry_event(p_feature, p_day, p_count)` (security invoker, `authenticated` only) does `insert ... on conflict (user_id, feature, day) do update set count = count + excluded.count, last_used_at = now()`. Count is clamped to `1..100000` per call.
- A shared catalogue in `src/lib/telemetry/features.ts` defines every event name, label, category and kind (`page`/`action`) and prevents typos.

### Client

- `src/lib/telemetry/client.ts` — `configureTelemetry({enabled, userId})` (called by the provider), `track(name)` no-op while disabled/unknown, in-memory + `localStorage` queue keyed by `day|feature`, deferred captures before the setting loads (dropped if telemetry is off), `flushTelemetry()` calling the RPC once per queued aggregate, `clearPendingTelemetry()`.
- `src/lib/telemetry/pending.ts` — pure queue arithmetic (add/merge/subtract/parse), unit-tested.
- `src/lib/telemetry/summary.ts` — pure aggregation and buckets, unit-tested.
- `src/features/telemetry/TelemetryProvider.tsx` — wraps `src/app/(app)/layout.tsx`; loads `user_settings.telemetry_enabled` for the signed-in user, configures the tracker, flushes on hide/`pagehide`/interval and exposes `useTelemetry()` (`enabled`, `setEnabled`, `deleteAll`, `refresh`).
- `src/features/telemetry/usePageView.ts` — counts one view of a page while telemetry is opted in.
- `src/features/telemetry/components/TelemetrySettings.tsx` — opt-in switch + delete-all, shown on `/data` (`DataExportView`).

### Usage summary (`/usage`)

`src/features/telemetry/components/UsageView.tsx` reads the owner's `telemetry_events` and shows every catalogued feature plus any retired/unknown names found in the data:

- Per feature: uses in the last **7 / 30 / 90 days**, **active days** (days with ≥1 use in 90 days), **last used**, and a 30-day usage bar.
- Buckets:
  - **Hot**: used in the last 7 days (age 0–6 days).
  - **Warm**: last used 7–29 days ago.
  - **Languishing**: never used, or last used 30+ days ago while the feature exists.
  - **Retired**: events in the data whose name is no longer in the catalogue.
- Includes "Delete all telemetry" and a refresh button; shows a hint (`supabase db push`) when the migration is missing.

## Operator-level analytics (follow-up #18)

The daily aggregate table already retains history until the owner uses "Delete all telemetry" or deletes the account; nothing expires automatically. `/usage` remains **owner-only** (7/30/90-day windows for the signed-in user). #18 covers the separate operator view: aggregate counts/trends **across opted-in users** over time (feature adoption, active users per day/month), built server-side with the service role and an operator authorization check. It must return aggregate-only data — never per-user rows, content, tokens or IPs — and deleted/opted-out users must drop out of subsequent aggregates. Whether operator analytics needs a separate opt-in from personal `/usage` is an open decision in #18.

## Event catalogue

Coarse events only; no payloads. `page.*` are view counters, others are meaningful user actions. Kept in sync with `src/lib/telemetry/features.ts`.

| Feature name | When tracked |
|---|---|
| `page.dashboard`, `page.tasks`, `page.timeline`, `page.goals`, `page.commitments`, `page.interruptions`, `page.calendar`, `page.load`, `page.outcomes`, `page.share`, `page.data`, `page.usage` | Page mounted |
| `calendar.view.agenda`, `calendar.view.week` | Switching calendar view mode |
| `calendar.task.quick_create` | Task created from a calendar slot |
| `calendar.task.edit` | Quick edit saved |
| `calendar.event.create`, `calendar.event.edit`, `calendar.event.delete` | Calendar entry (appointment/key date) created, edited or deleted from Calendar/Timeline |
| `calendar.day_light.set` | Day traffic light changed from calendar/dashboard |
| `task.quick_add` | Quick-add task created (Dashboard/Timeline/Calendar) |
| `task.create`, `task.complete`, `task.import`, `task.export_ics` | Task create (form/promote), complete, VTODO import, .ics export |
| `task.bulk_schedule` | Start/due assigned to selected tasks from the scheduling reminder |
| `task.overdue_badge_click` | Nav overdue badge opened |
| `task.carryover`, `task.fail`, `task.reset` | Goal-style task lifecycle actions (carry overdue to today, mark failed = VTODO CANCELLED, reset) |
| `task.link`, `task.unlink`, `task.convert_to_goal`, `task.convert_to_event`, `event.convert_to_task` | Linking/unlinking a task to a goal; task→goal; task→linked calendar entry (archived) and event→linked task (evidence kept) conversions |
| `task.dependency.add`, `task.dependency.update`, `task.dependency.waive`, `task.dependency.remove` | Precedence dependency edge added, hard/soft or note changed, waived/restored, unlinked (counts only — never task titles, notes or ids) |
| `task.load.push`, `task.load.split` | Day load planner applied a push or split plan to tasks and/or calendar events, including manually overridden target days (counts only — never titles, dates or ids) |
| `task.outcome.note`, `task.outcome.record_evidence`, `task.outcome.restore`, `task.outcome.hard_delete` | Outcome/learning note saved; outcome explicitly recorded as Timeline evidence; archived task restored; archived task hard-deleted with outcome history |
| `task.execution.start`, `task.execution.log`, `task.execution.stop`, `task.execution.edit`, `task.execution.delete` | Manual execution ledger actions on tasks (counts only — never labels, notes, task titles or times) |
| `automation.token.create`, `automation.token.rotate`, `automation.token.delete` | Automation API token lifecycle on Tasks (never token values) |
| `timeline.event.create`, `timeline.interruption.create`, `timeline.metric.log` | Capture actions (also Interruptions page add) |
| `timeline.tag.create`, `timeline.export_selected` | Tag/export actions |
| `timeline.heatmap.view`, `timeline.heatmap.chars`, `timeline.metrics.view`, `timeline.delegations.view` | Tabs opened; heatmap character measure selected |
| `goal.create`, `goal.status`, `goal.carryover`, `goal.reorder` | Goals actions (reorder = manual order saved, drag or ↑/↓) |
| `goal.link`, `goal.unlink`, `goal.convert_to_task` | Linking/unlinking a goal to a task; goal→task conversion |
| `commitment.create`, `commitment.edit`, `commitment.history_view` | Commitments actions |
| `share.link.create`, `share.link.rotate`, `share.link.delete`, `share.link.preview` | Share-link lifecycle |
| `share.day_light.set` | Day light changed on share hub |
| `share.export_ics`, `share.export_text` | One-off send-schedule export |
| `share.export_today_ics`, `share.export_today_text`, `share.export_tomorrow_ics`, `share.export_tomorrow_text` | One-click today/tomorrow schedule export (.ics download / text or Markdown copied) |
| `share.personal_feed.create`, `share.personal_feed.rotate` | Personal feed actions |
| `share.preferences_save` | Sharing display name / merge-window preferences saved |
| `external.add`, `external.refresh`, `external.import_event`, `external.import_task` | Subscription actions |
| `data.export_token.create`, `data.export_token.rotate` | Data export token actions |
| `data.json_preview` | Opening the JSON export URL from the app |
| `attachment.upload`, `attachment.delete`, `attachment.view`, `attachment.copy` | Attachment uploaded, deleted, preview lightbox opened, or copied during task↔goal conversion (counts only — never filenames, MIME types, sizes or contents) |
| `telemetry.enabled` | Telemetry switched on |

Not tracked: feature content, errors (keep those in server logs with fingerprints), response times, share-link/feed recipient behaviour.

## Flow

```mermaid
flowchart TD
  A["User action or page view"] --> B["track('calendar.task.edit')"]
  B --> C{"Telemetry enabled?"}
  C -->|no / not loaded yet| D["No-op (pre-load counts dropped if setting is off)"]
  C -->|yes| E["Coalesce count in memory + localStorage per feature + local day"]
  E --> F["Flush on visibilitychange / pagehide / 60s timer"]
  F --> G["Supabase RPC increment_telemetry_event (security invoker, RLS own rows)"]
  G --> H["Failure: keep counts queued, retry on next flush"]
  G --> I["/usage summary"]
  I --> J["Hot / Warm / Languishing / Retired with 7/30/90-day counts, active days, last used"]
```

## Retention & privacy notes

- Rows live as long as the account; aggregation means at most a few thousand small rows.
- "Delete all telemetry" removes all rows for the user (RLS delete) and clears the local queue.
- The JSON data export (`/api/export/[token]`) does **not** include `telemetry_events` or `user_settings`. If it is ever extended, use an opt-in dataset (`datasets=telemetry`) so existing scripts don't change shape.
- Password/email never appears; `user_id` is the only identifier, readable only by the owner under RLS.
- Never add `track()` to public token routes (`/api/calendar/share/*`, `/api/calendar/feed/*`, `/api/export/*`) or the share-link feed; those are recipient-facing.

## Implementation slices (GitHub)

1. #13 Core + storage + opt-in switch — done (`c82b59c`).
2. #14 Instrumentation — done (`43204f1`).
3. #15 Usage summary page — done (`c82b59c`, `/usage`).
4. #16 Privacy/security/retention review — done; live RLS verified 2026-12-19 with two temporary auth users (created and deleted cleanly): anon select returns `[]` and anon writes/RPC are rejected `401`/`42501`; each user reads/writes only own `user_settings`/`telemetry_events`, cross-user inserts/updates are rejected `403`/`42501`, cross-user deletes affect 0 rows, owner RPC aggregates `count` atomically (`+2`), owner delete-all clears rows, and deleting a user cascades their telemetry/settings to 0 rows.
5. #18 Operator-level analytics — aggregate usage across opted-in users over time, server-side and aggregate-only (open follow-up).

Settled open questions: toggle storage = reusable `user_settings` table; summary lives at `/usage` (linked from `/data#telemetry` and nav); page views are counted; local-hour buckets remain out of scope.
