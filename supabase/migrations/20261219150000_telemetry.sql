-- Optional, privacy-first feature-usage telemetry (#12, #13).
--
-- Opt-in (default off). Only aggregates `(user, feature, local day, count)`:
-- no titles, notes, tags, tokens, URLs, IP addresses or user agents.
--
-- `user_settings` holds per-user preferences and is reusable for future flags.
-- `telemetry_events` is readable/writable only by its owner via RLS.

create table if not exists public.user_settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  telemetry_enabled boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists user_settings_set_updated_at on public.user_settings;
create trigger user_settings_set_updated_at
  before update on public.user_settings
  for each row execute function public.set_updated_at();

alter table public.user_settings enable row level security;

create policy "user_settings_select_own" on public.user_settings
  for select using (auth.uid() = user_id);
create policy "user_settings_insert_own" on public.user_settings
  for insert with check (auth.uid() = user_id);
create policy "user_settings_update_own" on public.user_settings
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "user_settings_delete_own" on public.user_settings
  for delete using (auth.uid() = user_id);

create table if not exists public.telemetry_events (
  user_id uuid not null references auth.users(id) on delete cascade,
  feature text not null check (char_length(feature) between 1 and 64),
  day date not null,
  count integer not null default 1 check (count > 0),
  first_used_at timestamptz not null default now(),
  last_used_at timestamptz not null default now(),
  primary key (user_id, feature, day)
);

create index if not exists telemetry_events_user_day_idx on public.telemetry_events (user_id, day);

alter table public.telemetry_events enable row level security;

create policy "telemetry_events_select_own" on public.telemetry_events
  for select using (auth.uid() = user_id);
create policy "telemetry_events_insert_own" on public.telemetry_events
  for insert with check (auth.uid() = user_id);
create policy "telemetry_events_update_own" on public.telemetry_events
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "telemetry_events_delete_own" on public.telemetry_events
  for delete using (auth.uid() = user_id);

-- Atomic increment used by the browser tracker (security invoker: RLS applies).
create or replace function public.increment_telemetry_event(
  p_feature text,
  p_day date,
  p_count integer default 1
)
returns void
language sql
security invoker
set search_path = public
as $$
  insert into public.telemetry_events (user_id, feature, day, count, first_used_at, last_used_at)
  values (auth.uid(), p_feature, p_day, greatest(1, least(coalesce(p_count, 1), 100000)), now(), now())
  on conflict (user_id, feature, day) do update
    set count = telemetry_events.count + excluded.count,
        last_used_at = now();
$$;

revoke all on function public.increment_telemetry_event(text, date, integer) from public;
grant execute on function public.increment_telemetry_event(text, date, integer) to authenticated;
