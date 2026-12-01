-- Event tagging support

-- 1. Tags table
create table if not exists public.tags (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  color text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, name)
);

drop trigger if exists tags_set_updated_at on public.tags;
create trigger tags_set_updated_at
  before update on public.tags
  for each row execute function public.set_updated_at();

create index if not exists tags_user_name_idx on public.tags (user_id, name);

alter table public.tags enable row level security;

create policy "tags_select_own" on public.tags
  for select using (auth.uid() = user_id);
create policy "tags_insert_own" on public.tags
  for insert with check (auth.uid() = user_id);
create policy "tags_update_own" on public.tags
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "tags_delete_own" on public.tags
  for delete using (auth.uid() = user_id);

-- 2. Event <-> Tag junction
create table if not exists public.event_tags (
  event_id uuid not null references public.events(id) on delete cascade,
  tag_id uuid not null references public.tags(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (event_id, tag_id)
);

create index if not exists event_tags_tag_idx on public.event_tags (tag_id);

alter table public.event_tags enable row level security;

-- RLS via event ownership
create policy "event_tags_select_own" on public.event_tags
  for select using (
    exists (select 1 from public.events e where e.id = event_id and e.user_id = auth.uid())
  );
create policy "event_tags_insert_own" on public.event_tags
  for insert with check (
    exists (select 1 from public.events e where e.id = event_id and e.user_id = auth.uid())
    and exists (select 1 from public.tags t where t.id = tag_id and t.user_id = auth.uid())
  );
create policy "event_tags_delete_own" on public.event_tags
  for delete using (
    exists (select 1 from public.events e where e.id = event_id and e.user_id = auth.uid())
  );
