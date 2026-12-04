-- Personal calendar feed (secret token URL) for subscribing from calendar apps.
-- Token is a bearer secret: anyone with the URL can read the selected feed items.

create table if not exists public.calendar_feeds (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade unique,
  token text not null unique default (replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '')),
  enabled boolean not null default true,
  include_events boolean not null default true,
  include_tasks boolean not null default true,
  include_interruptions boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists calendar_feeds_token_idx on public.calendar_feeds (token);

alter table public.calendar_feeds enable row level security;

create policy "calendar_feeds_select_own" on public.calendar_feeds
  for select using (auth.uid() = user_id);
create policy "calendar_feeds_insert_own" on public.calendar_feeds
  for insert with check (auth.uid() = user_id);
create policy "calendar_feeds_update_own" on public.calendar_feeds
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "calendar_feeds_delete_own" on public.calendar_feeds
  for delete using (auth.uid() = user_id);
