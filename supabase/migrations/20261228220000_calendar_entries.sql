-- First-class calendar entries (events table extension).
--
-- Existing timeline markers stay `log` (the default). Appointments and key
-- dates share the same table, attachments, share-link source filters and
-- calendar exports, while Timeline/Heatmap only treat `log` rows as activity.
-- Per-event `privacy` follows the same full/partial/busy traffic-light model
-- as tasks, so context dates and locations can be redacted per entry.

alter table public.events
  add column if not exists kind text not null default 'log',
  add column if not exists ends_at timestamptz,
  add column if not exists all_day boolean not null default false,
  add column if not exists location text,
  add column if not exists recurrence text,
  add column if not exists privacy text not null default 'full';

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'events_kind_check') then
    alter table public.events add constraint events_kind_check
      check (kind in ('log', 'appointment', 'key_date'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'events_recurrence_check') then
    alter table public.events add constraint events_recurrence_check
      check (recurrence is null or recurrence in ('daily', 'weekly', 'monthly', 'yearly'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'events_privacy_check') then
    alter table public.events add constraint events_privacy_check
      check (privacy in ('full', 'partial', 'busy'));
  end if;
end $$;

-- Speeds up recurring/overlapping event queries in feeds and the Calendar.
create index if not exists events_user_ends_idx on public.events (user_id, ends_at) where ends_at is not null;
