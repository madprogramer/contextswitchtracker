-- External calendar subscriptions (ICS URLs). URLs may contain secrets (private calendar links).
create table if not exists public.calendar_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  url text not null,
  color text,
  enabled boolean not null default true,
  last_fetched_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists calendar_subscriptions_user_id_idx on public.calendar_subscriptions (user_id);

alter table public.calendar_subscriptions enable row level security;

create policy "calendar_subscriptions_select_own" on public.calendar_subscriptions
  for select using (auth.uid() = user_id);
create policy "calendar_subscriptions_insert_own" on public.calendar_subscriptions
  for insert with check (auth.uid() = user_id);
create policy "calendar_subscriptions_update_own" on public.calendar_subscriptions
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "calendar_subscriptions_delete_own" on public.calendar_subscriptions
  for delete using (auth.uid() = user_id);
