-- contextswitchtracker initial schema
-- Single-user MVP: tables scoped to auth.uid() via RLS.

-- Goals: daily checklist items
create table if not exists public.goals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  date date not null default (now() at time zone 'utc')::date,
  title text not null,
  done boolean not null default false,
  position integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Events: timestamped markers on the timeline
-- Start/stop semantics are derived later from other events, not fixed here.
create table if not exists public.events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  occurred_at timestamptz not null default now(),
  title text not null,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Interruptions: branches along the shared timeline; may anchor to an event
create table if not exists public.interruptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  occurred_at timestamptz not null default now(),
  title text not null,
  resolved_at timestamptz,
  event_id uuid references public.events(id) on delete set null,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- updated_at trigger helper
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists goals_set_updated_at on public.goals;
create trigger goals_set_updated_at
  before update on public.goals
  for each row execute function public.set_updated_at();

drop trigger if exists events_set_updated_at on public.events;
create trigger events_set_updated_at
  before update on public.events
  for each row execute function public.set_updated_at();

drop trigger if exists interruptions_set_updated_at on public.interruptions;
create trigger interruptions_set_updated_at
  before update on public.interruptions
  for each row execute function public.set_updated_at();

-- Indexes for timeline queries
create index if not exists goals_user_date_idx on public.goals (user_id, date);
create index if not exists events_user_occurred_idx on public.events (user_id, occurred_at);
create index if not exists interruptions_user_occurred_idx on public.interruptions (user_id, occurred_at);

-- RLS
alter table public.goals enable row level security;
alter table public.events enable row level security;
alter table public.interruptions enable row level security;

-- Goals policies
create policy "goals_select_own" on public.goals
  for select using (auth.uid() = user_id);
create policy "goals_insert_own" on public.goals
  for insert with check (auth.uid() = user_id);
create policy "goals_update_own" on public.goals
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "goals_delete_own" on public.goals
  for delete using (auth.uid() = user_id);

-- Events policies
create policy "events_select_own" on public.events
  for select using (auth.uid() = user_id);
create policy "events_insert_own" on public.events
  for insert with check (auth.uid() = user_id);
create policy "events_update_own" on public.events
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "events_delete_own" on public.events
  for delete using (auth.uid() = user_id);

-- Interruptions policies
create policy "interruptions_select_own" on public.interruptions
  for select using (auth.uid() = user_id);
create policy "interruptions_insert_own" on public.interruptions
  for insert with check (auth.uid() = user_id);
create policy "interruptions_update_own" on public.interruptions
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "interruptions_delete_own" on public.interruptions
  for delete using (auth.uid() = user_id);

-- Shared timeline view (events + interruptions aligned by occurred_at)
create or replace view public.timeline as
  select
    'event'::text as kind,
    id,
    user_id,
    occurred_at,
    title,
    notes,
    null::timestamptz as resolved_at,
    null::uuid as event_id
  from public.events
  union all
  select
    'interruption'::text as kind,
    id,
    user_id,
    occurred_at,
    title,
    notes,
    resolved_at,
    event_id
  from public.interruptions;
