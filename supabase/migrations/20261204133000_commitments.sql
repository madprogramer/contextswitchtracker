-- Long-term commitments: time allocation + objective goals

create table if not exists public.commitments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  type text not null check (type in ('time_allocation', 'objective')),
  title text not null,
  status text not null default 'active' check (status in ('active', 'paused', 'done')),

  -- time allocation
  tag_id uuid references public.tags(id) on delete set null,
  period text check (period in ('day', 'week')),
  target_minutes integer check (target_minutes is null or target_minutes > 0),

  -- objective
  metric_name text,
  direction text check (direction in ('above', 'below', 'between')),
  target_value numeric,
  range_min numeric,
  range_max numeric,

  -- shared
  mission text,
  starts_on date not null default current_date,
  ends_on date,
  review_on date,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists commitments_set_updated_at on public.commitments;
create trigger commitments_set_updated_at
  before update on public.commitments
  for each row execute function public.set_updated_at();

create index if not exists commitments_user_status_idx on public.commitments (user_id, status);
create index if not exists commitments_user_type_idx on public.commitments (user_id, type);

alter table public.commitments enable row level security;

create policy "commitments_select_own" on public.commitments
  for select using (auth.uid() = user_id);
create policy "commitments_insert_own" on public.commitments
  for insert with check (auth.uid() = user_id);
create policy "commitments_update_own" on public.commitments
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "commitments_delete_own" on public.commitments
  for delete using (auth.uid() = user_id);

-- Manual time logs for time-allocation commitments
create table if not exists public.commitment_time_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  commitment_id uuid not null references public.commitments(id) on delete cascade,
  minutes integer not null check (minutes > 0),
  logged_on date not null default current_date,
  note text,
  created_at timestamptz not null default now()
);

create index if not exists commitment_time_logs_commitment_idx on public.commitment_time_logs (commitment_id, logged_on);
create index if not exists commitment_time_logs_user_idx on public.commitment_time_logs (user_id, logged_on);

alter table public.commitment_time_logs enable row level security;

create policy "commitment_time_logs_select_own" on public.commitment_time_logs
  for select using (auth.uid() = user_id);
create policy "commitment_time_logs_insert_own" on public.commitment_time_logs
  for insert with check (auth.uid() = user_id);
create policy "commitment_time_logs_update_own" on public.commitment_time_logs
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "commitment_time_logs_delete_own" on public.commitment_time_logs
  for delete using (auth.uid() = user_id);
