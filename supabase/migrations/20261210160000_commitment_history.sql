-- Daily commitment history + revision log.
-- Daily rows snapshot the evaluation (target satisfied/broken) per commitment per local date.
-- Revision rows record edits to commitments over time.

create table if not exists public.commitment_history (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  commitment_id uuid not null references public.commitments(id) on delete cascade,
  date date not null,
  kind text not null check (kind in ('time_allocation', 'objective')),

  -- evaluation
  outcome text not null check (outcome in ('satisfied', 'broken', 'no_data')),
  metric_value numeric,
  progress_minutes integer,
  target_minutes integer,
  target_value numeric,
  range_min numeric,
  range_max numeric,

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (commitment_id, date)
);

create index if not exists commitment_history_commitment_date_idx
  on public.commitment_history (commitment_id, date desc);
create index if not exists commitment_history_user_date_idx
  on public.commitment_history (user_id, date desc);

alter table public.commitment_history enable row level security;

create policy "commitment_history_select_own" on public.commitment_history
  for select using (auth.uid() = user_id);
create policy "commitment_history_insert_own" on public.commitment_history
  for insert with check (auth.uid() = user_id);
create policy "commitment_history_update_own" on public.commitment_history
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "commitment_history_delete_own" on public.commitment_history
  for delete using (auth.uid() = user_id);

create table if not exists public.commitment_revisions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  commitment_id uuid not null references public.commitments(id) on delete cascade,
  changed_at timestamptz not null default now(),
  changes jsonb not null
);

create index if not exists commitment_revisions_commitment_idx
  on public.commitment_revisions (commitment_id, changed_at desc);
create index if not exists commitment_revisions_user_idx
  on public.commitment_revisions (user_id, changed_at desc);

alter table public.commitment_revisions enable row level security;

create policy "commitment_revisions_select_own" on public.commitment_revisions
  for select using (auth.uid() = user_id);
create policy "commitment_revisions_insert_own" on public.commitment_revisions
  for insert with check (auth.uid() = user_id);
create policy "commitment_revisions_delete_own" on public.commitment_revisions
  for delete using (auth.uid() = user_id);
