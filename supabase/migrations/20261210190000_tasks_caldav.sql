-- Align tasks with CalDAV/VTODO (RFC 5545 VTODO + RFC 4791 collections).
-- Existing tasks are backfilled and keep working: `done` stays as a convenience flag,
-- `status`/`completed_at` are the standard representation.

create table if not exists public.task_lists (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  uid text not null,
  color text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists task_lists_user_uid_key on public.task_lists (user_id, uid);
create index if not exists task_lists_user_name_idx on public.task_lists (user_id, name);

drop trigger if exists task_lists_set_updated_at on public.task_lists;
create trigger task_lists_set_updated_at
  before update on public.task_lists
  for each row execute function public.set_updated_at();

alter table public.task_lists enable row level security;

create policy "task_lists_select_own" on public.task_lists
  for select using (auth.uid() = user_id);
create policy "task_lists_insert_own" on public.task_lists
  for insert with check (auth.uid() = user_id);
create policy "task_lists_update_own" on public.task_lists
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "task_lists_delete_own" on public.task_lists
  for delete using (auth.uid() = user_id);

alter table public.tasks
  add column if not exists uid text,
  add column if not exists notes text,
  add column if not exists due_at timestamptz,
  add column if not exists dtstart_at timestamptz,
  add column if not exists priority smallint,
  add column if not exists status text,
  add column if not exists percent_complete smallint,
  add column if not exists completed_at timestamptz,
  add column if not exists list_id uuid references public.task_lists(id) on delete set null,
  add column if not exists parent_id uuid references public.tasks(id) on delete set null,
  add column if not exists sequence integer not null default 0;

-- Backfill existing rows so the standard fields are always populated.
update public.tasks
  set uid = 'cst-task-' || id || '@contextswitchtracker'
  where uid is null;

update public.tasks
  set status = case when done then 'COMPLETED' else 'NEEDS-ACTION' end
  where status is null;

update public.tasks
  set percent_complete = case when done then 100 else 0 end
  where percent_complete is null;

update public.tasks
  set completed_at = updated_at
  where done and completed_at is null;

update public.tasks
  set priority = 0
  where priority is null;

alter table public.tasks alter column uid set not null;
alter table public.tasks alter column status set default 'NEEDS-ACTION';
alter table public.tasks alter column status set not null;
alter table public.tasks alter column percent_complete set default 0;
alter table public.tasks alter column percent_complete set not null;
alter table public.tasks alter column priority set default 0;
alter table public.tasks alter column priority set not null;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'tasks_user_uid_key') then
    alter table public.tasks add constraint tasks_user_uid_key unique (user_id, uid);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'tasks_status_check') then
    alter table public.tasks add constraint tasks_status_check
      check (status in ('NEEDS-ACTION', 'IN-PROCESS', 'COMPLETED', 'CANCELLED'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'tasks_priority_check') then
    alter table public.tasks add constraint tasks_priority_check
      check (priority between 0 and 9);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'tasks_percent_complete_check') then
    alter table public.tasks add constraint tasks_percent_complete_check
      check (percent_complete between 0 and 100);
  end if;
end $$;

create index if not exists tasks_user_due_idx on public.tasks (user_id, due_at);
create index if not exists tasks_list_idx on public.tasks (list_id);
create index if not exists tasks_parent_idx on public.tasks (parent_id);
