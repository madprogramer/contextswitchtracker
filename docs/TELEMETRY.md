# Telemetry design (optional, privacy-first)

Status: **proposal / long-term** — tracked on GitHub (epic + sub-issues). Nothing is collected yet.

## Goal

Know which features are used often and which are languishing, so development effort goes where it matters.
This is a single-user personal app, so "analytics" means **the owner seeing their own usage** — not third-party tracking, not advertising, not per-event profiling.

## Principles

1. **Opt-in, off by default.** A switch (Data or new Settings section) enables collection. Turning it off stops sending; the UI also offers "delete all telemetry".
2. **Names, counts, days — nothing else.** Each record is `feature event name × local day × count`. No titles, notes, tags, dates of events, task text, metric values, tokens, URLs, file names, email, IP address, user agent or referrer.
3. **No third-party scripts.** No Google Analytics, Plausible, Umami or external pixels. Data stays in your Supabase project, next to your data.
4. **Owner-only.** Telemetry rows are scoped to `auth.uid()` with the same RLS pattern as everything else and are never exposed by share links, feeds, or the public export endpoint (unless explicitly added to the JSON export later).
5. **Only inside the app.** Share-link/feed recipients are not tracked; the existing `last_accessed_at` on share links remains the only recipient signal. No tracking on `/login` or public token routes.
6. **Cheap.** One row per `(user, feature, day)` incremented client-side — a few dozen rows per month, not an event log. Client sends via the normal anon-key session (RLS insert/update own rows), batching/flushing on navigation and periodically; failures are dropped silently and never block the UI.
7. **Delete-friendly.** A `delete all telemetry` action and the cascade when a user is deleted remove everything.

## Proposed storage

Migration `telemetry_events` (not created yet):

```sql
create table if not exists public.telemetry_events (
  user_id uuid not null references auth.users(id) on delete cascade,
  feature text not null,          -- e.g. 'calendar.share_link.create'
  day date not null,              -- owner's local date (YYYY-MM-DD)
  count integer not null default 0,
  first_used_at timestamptz not null default now(),
  last_used_at timestamptz not null default now(),
  primary key (user_id, feature, day)
);
```

- RLS: select/insert/update/delete only when `auth.uid() = user_id`.
- Increment with upsert (`on conflict (user_id, feature, day) do update set count = count + 1, last_used_at = now()`); client coalesces per page session so a normal day is a handful of writes.
- A shared `feature` catalogue constant in `src/lib/telemetry/features.ts` prevents typos and documents what is tracked.

### Alternative considered

Self-hosted Umami / Plausible Cloud or SQL-less counters. Rejected as the default because it adds another service, an external script, and an IP-harvesting surface for one user. Can be revisited if more than one person ever uses an instance.

## Event catalogue (draft)

Coarse actions only; no payloads. Marked `page.*` are simple view counters, `action.*` are meaningful user actions.

| Feature name | When tracked |
|---|---|
| `page.dashboard`, `page.tasks`, `page.timeline`, `page.calendar`, `page.share`, `page.goals`, `page.commitments`, `page.interruptions`, `page.data` | Page mounted |
| `calendar.view.agenda`, `calendar.view.week` | Switching calendar view mode |
| `calendar.task.quick_create` | Task created from a calendar slot |
| `calendar.task.edit` | Quick edit saved |
| `calendar.day_light.set` | Day traffic light changed |
| `task.quick_add` | Quick-add task created (Dashboard or Timeline) |
| `task.create`, `task.complete`, `task.import`, `task.export_ics` | Tasks page actions |
| `task.overdue_badge_click` | Nav overdue badge opened |
| `timeline.event.create`, `timeline.interruption.create`, `timeline.metric.log` | Capture actions |
| `timeline.tag.create`, `timeline.export_ics` | Tag/export actions |
| `timeline.heatmap.view`, `timeline.metrics.view` | Tabs opened |
| `goal.create`, `goal.status`, `goal.carryover` | Goals actions |
| `commitment.create`, `commitment.edit`, `commitment.history_view` | Commitments actions |
| `share.link.create`, `share.link.rotate`, `share.link.delete`, `share.link.preview` | Share-link lifecycle |
| `share.day_light.set` | Day light changed on share page |
| `share.export_ics`, `share.export_text` | One-off send-schedule export |
| `share.personal_feed.create`, `share.personal_feed.rotate` | Personal feed actions |
| `external.add`, `external.refresh`, `external.import_event`, `external.import_task` | Subscription actions |
| `data.export_token.create`, `data.export_token.rotate` | Data export token actions |
| `data.json_preview` | Opening the JSON export URL from the app |
| `telemetry.enabled`, `telemetry.disabled`, `telemetry.deleted` | Consent changes |

Not tracked: feature-level content, errors (keep those in server logs with fingerprints), response times, share-link/feed recipient behaviour.

## Flow

```mermaid
flowchart TD
  A["User action or page view"] --> B["track('calendar.share_link.create')"]
  B --> C{"Telemetry enabled?"}
  C -->|no| D["No-op (nothing stored or sent)"]
  C -->|yes| E["Coalesce count in memory/localStorage buffer per feature + local day"]
  E --> F["Flush on visibilitychange / navigation / every few minutes"]
  F --> G["Supabase upsert into telemetry_events (RLS own rows)"]
  G --> H["Failure: drop silently; retry once on next flush"]
  G --> I["Usage summary page /usage or /data#usage"]
  I --> J["Per-feature counts in last 7/30/90 days; last used; languishing list"]
```

## Usage summary ("what's used vs languishing")

A simple page (likely under `/data` or `/usage`) reading the owner's `telemetry_events`:

- Per feature: uses in the last 7 / 30 / 90 days, active days, last used.
- Sort/buckets:
  - **Hot**: used in the last 7 days.
  - **Warm**: last used 8–30 days ago.
  - **Languishing**: never used, or last used more than 30 days ago while its page/feature exists.
  - **Retired**: features removed from the catalogue (shown for cleanup).
- A small table plus a bar chart or calendar heatmap; no external chart library required.
- Pages with no actions (e.g. `/interruptions`) can be judged by page views; features only exposed inside another page use their action features.

## Retention & privacy notes

- Rows live as long as the account; aggregation means at most a few thousand small rows.
- "Delete telemetry" removes all rows for the user (RLS delete).
- Add the telemetry table to the README secrets/privacy warnings: it reveals *which* features you use and when (day granularity), but not what was in them.
- If the JSON data export is extended to include telemetry, do it as an opt-in dataset (`datasets=telemetry`) so existing scripts don't change shape.
- Password/email never appears; `user_id` is the only identifier, readable only by the owner under RLS.

## Implementation slices

1. **Core**: catalogue + `track()` helper + opt-in switch + local buffer/flush + no-op when disabled (adds `telemetry_enabled` flag or a `user_settings` row; needs migration).
2. **Storage**: `telemetry_events` migration + RLS; decide where the toggle lives (Data page or new Settings).
3. **Instrumentation**: add `track()` calls at the actions listed above (client components; no server tracking except optional page hits).
4. **Usage summary page**: counts/trends + languishing list + delete-all button.
5. **Docs & privacy review**: README note, update flowcharts, verify RLS with an anon-key test, confirm no recipient/public endpoints leak telemetry.

Open questions to settle before coding:

- Toggle storage: a `telemetry_enabled` column on a new `user_settings` table vs. a dedicated `telemetry_settings` row? (A `user_settings` table is reusable.)
- Where the summary lives: `/data` section or its own `/usage` route?
- Whether page views should be tracked at all, or only explicit actions (less data, simpler).
- Whether to capture local-hour buckets (e.g. "mornings vs evenings") — currently out of scope for privacy simplicity.
