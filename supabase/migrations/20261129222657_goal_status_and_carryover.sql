-- Goal status, carry-over, and metrics support

-- 1. Upgrade goals table
alter table public.goals
  add column if not exists status text not null default 'pending',
  add column if not exists criterion text,
  add column if not exists notes text,
  add column if not exists carried_from uuid references public.goals(id) on delete set null;

-- migrate any existing done boolean into status (if column still exists)
do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'goals' and column_name = 'done'
  ) then
    update public.goals set status = case when done then 'done' else 'pending' end;
    alter table public.goals drop column done;
  end if;
end $$;

-- enforce allowed statuses
alter table public.goals
  drop constraint if exists goals_status_check;
alter table public.goals
  add constraint goals_status_check
  check (status in ('pending', 'done', 'failed', 'carried'));

create index if not exists goals_user_status_idx on public.goals (user_id, status);

-- 2. Metrics table (future-proofing for quantitative goals)
create table if not exists public.metrics (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  value numeric,
  unit text,
  goal_id uuid references public.goals(id) on delete set null,
  recorded_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists metrics_set_updated_at on public.metrics;
create trigger metrics_set_updated_at
  before update on public.metrics
  for each row execute function public.set_updated_at();

create index if not exists metrics_user_recorded_idx on public.metrics (user_id, recorded_at);
create index if not exists metrics_goal_idx on public.metrics (goal_id);

alter table public.metrics enable row level security;

create policy "metrics_select_own" on public.metrics
  for select using (auth.uid() = user_id);
create policy "metrics_insert_own" on public.metrics
  for insert with check (auth.uid() = user_id);
create policy "metrics_update_own" on public.metrics
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "metrics_delete_own" on public.metrics
  for delete using (auth.uid() = user_id);
