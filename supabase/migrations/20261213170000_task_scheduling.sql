-- Task time-of-day scheduling (#4).
--
-- Tasks keep instants in due_at / dtstart_at. These flags record that a value
-- is date-only (VTODO `VALUE=DATE`): date-only due is stored as 23:59 local,
-- date-only start as 00:00 local, so sorting/overdue logic keeps working.

alter table public.tasks
  add column if not exists due_all_day boolean not null default false,
  add column if not exists dtstart_all_day boolean not null default false;

-- Backfill: before this migration the UI could only set a due *date*, saved as 23:59 local.
-- CST's users so far are in Copenhagen; adjust the zone if that's not true for your data.
update public.tasks
  set due_all_day = true
  where due_at is not null
    and not due_all_day
    and to_char(due_at at time zone 'Europe/Copenhagen', 'HH24:MI') = '23:59';

update public.tasks
  set dtstart_all_day = true
  where dtstart_at is not null
    and not dtstart_all_day
    and to_char(dtstart_at at time zone 'Europe/Copenhagen', 'HH24:MI') = '00:00';

-- Owner's IANA zone for the personal feed, so date-only tasks publish the right calendar date.
alter table public.calendar_feeds
  add column if not exists time_zone text not null default 'UTC';
