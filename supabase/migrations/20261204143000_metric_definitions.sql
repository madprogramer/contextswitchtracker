-- Metric definitions (tags-like taxonomy) for metrics.
-- Goals: canonical metric names, categories, rename without fragmentation.
-- Backfills from existing metrics.name; keeps metrics.name as denormalized/backcompat.

create table if not exists public.metric_definitions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(trim(name)) > 0),
  category text,
  color text,
  created_at timestamptz not null default now()
);

create unique index if not exists metric_definitions_user_lower_name_uidx
  on public.metric_definitions (user_id, lower(name));
create index if not exists metric_definitions_user_id_idx
  on public.metric_definitions (user_id);

alter table public.metric_definitions enable row level security;

create policy "metric_definitions_select_own" on public.metric_definitions
  for select using (auth.uid() = user_id);
create policy "metric_definitions_insert_own" on public.metric_definitions
  for insert with check (auth.uid() = user_id);
create policy "metric_definitions_update_own" on public.metric_definitions
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "metric_definitions_delete_own" on public.metric_definitions
  for delete using (auth.uid() = user_id);

alter table public.metrics
  add column if not exists metric_definition_id uuid references public.metric_definitions(id) on delete set null;

create index if not exists metrics_metric_definition_id_idx
  on public.metrics (metric_definition_id);

-- Backfill definitions from existing metric names (pick most recently used casing).
insert into public.metric_definitions (user_id, name)
select distinct on (m.user_id, lower(m.name)) m.user_id, btrim(m.name)
from public.metrics m
where m.name is not null and btrim(m.name) <> ''
order by m.user_id, lower(m.name), m.recorded_at desc
on conflict (user_id, lower(name)) do nothing;

-- Link existing metric rows to definitions.
update public.metrics m
set metric_definition_id = d.id
from public.metric_definitions d
where m.metric_definition_id is null
  and d.user_id = m.user_id
  and lower(d.name) = lower(m.name);

-- Keep metrics.name in sync when definition is renamed (optional convenience trigger).
create or replace function public.sync_metric_name_from_definition()
returns trigger
language plpgsql
as $$
begin
  if (new.name is distinct from old.name) then
    update public.metrics
      set name = new.name
      where metric_definition_id = new.id;
  end if;
  return new;
end;
$$;

drop trigger if exists metric_definitions_sync_name on public.metric_definitions;
create trigger metric_definitions_sync_name
after update of name on public.metric_definitions
for each row execute function public.sync_metric_name_from_definition();
