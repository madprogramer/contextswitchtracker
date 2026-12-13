-- Privacy levels for sharing the schedule with other people (#3).
--
-- Transparency levels ("traffic light"):
--   full    (green)  title + notes
--   partial (yellow) title only
--   busy    (red)    "Busy" block only
--
-- What a recipient sees = the LEAST transparent of:
--   share link level (per person/calendar) × day light × task light.
--
-- Share tokens are bearer secrets stored in plain text (so the URL can be
-- copied again). Anyone with a URL - or with read access to this table - can
-- read that link's view of the schedule. Rotating the token revokes the URL.

create table if not exists public.calendar_shares (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(trim(name)) > 0),
  token text not null unique default (replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '')),
  enabled boolean not null default true,
  level text not null default 'busy' check (level in ('full', 'partial', 'busy')),
  include_events boolean not null default true,
  include_tasks boolean not null default true,
  include_interruptions boolean not null default false,
  -- IANA zone of the owner, used to map items to the day lights server-side.
  time_zone text not null default 'UTC',
  last_accessed_at timestamptz,
  rotated_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists calendar_shares_user_idx on public.calendar_shares (user_id);

drop trigger if exists calendar_shares_set_updated_at on public.calendar_shares;
create trigger calendar_shares_set_updated_at
  before update on public.calendar_shares
  for each row execute function public.set_updated_at();

alter table public.calendar_shares enable row level security;

create policy "calendar_shares_select_own" on public.calendar_shares
  for select using (auth.uid() = user_id);
create policy "calendar_shares_insert_own" on public.calendar_shares
  for insert with check (auth.uid() = user_id);
create policy "calendar_shares_update_own" on public.calendar_shares
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "calendar_shares_delete_own" on public.calendar_shares
  for delete using (auth.uid() = user_id);

-- Day traffic light. No row = green (full); the link level still applies.
create table if not exists public.day_privacy (
  user_id uuid not null references auth.users(id) on delete cascade,
  date date not null,
  level text not null check (level in ('full', 'partial', 'busy')),
  updated_at timestamptz not null default now(),
  primary key (user_id, date)
);

drop trigger if exists day_privacy_set_updated_at on public.day_privacy;
create trigger day_privacy_set_updated_at
  before update on public.day_privacy
  for each row execute function public.set_updated_at();

alter table public.day_privacy enable row level security;

create policy "day_privacy_select_own" on public.day_privacy
  for select using (auth.uid() = user_id);
create policy "day_privacy_insert_own" on public.day_privacy
  for insert with check (auth.uid() = user_id);
create policy "day_privacy_update_own" on public.day_privacy
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "day_privacy_delete_own" on public.day_privacy
  for delete using (auth.uid() = user_id);

-- Task traffic light (default green = no extra restriction).
alter table public.tasks
  add column if not exists privacy text not null default 'full';

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'tasks_privacy_check') then
    alter table public.tasks add constraint tasks_privacy_check
      check (privacy in ('full', 'partial', 'busy'));
  end if;
end $$;
