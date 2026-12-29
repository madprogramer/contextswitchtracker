-- Durable task outcomes, archive/provenance links and non-destructive conversions.
--
-- Tasks remain falsifiable commitments in the task-artifact cycle:
-- - `closed_at` stores the explicit close moment (success or failure), stable
--   when the task is edited later; `updated_at` stays "last modified".
-- - `task_outcomes` is an append-only ledger of closure outcomes (success/failed,
--   closed_at, optional note) so task history/capacity survives re-opens and
--   archived tasks. Existing closed tasks are backfilled.
-- - `archived_at` hides converted items from active lists while keeping them
--   recoverable under Outcomes / Capacity.
-- - `events.source_task_id` links a calendar event back to the task it was
--   created from (tasks already have `source_event_id`).

alter table public.tasks
  add column if not exists closed_at timestamptz,
  add column if not exists outcome_note text,
  add column if not exists archived_at timestamptz;

alter table public.events
  add column if not exists source_task_id uuid references public.tasks(id) on delete set null;

create index if not exists events_user_source_task_idx
  on public.events (user_id, source_task_id) where source_task_id is not null;
create index if not exists tasks_user_archived_idx
  on public.tasks (user_id, archived_at) where archived_at is not null;

create table if not exists public.task_outcomes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  task_id uuid not null references public.tasks(id) on delete cascade,
  outcome text not null check (outcome in ('success', 'failed')),
  closed_at timestamptz not null default now(),
  note text,
  created_at timestamptz not null default now()
);

create index if not exists task_outcomes_user_closed_idx on public.task_outcomes (user_id, closed_at desc);
create index if not exists task_outcomes_task_idx on public.task_outcomes (task_id, closed_at desc);
create index if not exists tasks_user_closed_idx
  on public.tasks (user_id, closed_at desc) where closed_at is not null;

alter table public.task_outcomes enable row level security;

-- Append-only ledger: owners can read their outcomes; outcome rows are written
-- by the SECURITY DEFINER task trigger below. No client UPDATE/DELETE policy
-- exists, so the only way to remove outcome history is an explicit hard delete
-- of the owning task (foreign-key cascade, which bypasses RLS).
drop policy if exists "task_outcomes_select_own" on public.task_outcomes;
create policy "task_outcomes_select_own" on public.task_outcomes
  for select using (auth.uid() = user_id);

drop policy if exists "task_outcomes_insert_own" on public.task_outcomes;
drop policy if exists "task_outcomes_update_own" on public.task_outcomes;
drop policy if exists "task_outcomes_delete_own" on public.task_outcomes;

-- Backfill closure history from existing task rows (one record per already-closed task).
insert into public.task_outcomes (user_id, task_id, outcome, closed_at)
select
  t.user_id,
  t.id,
  case when t.status = 'COMPLETED' then 'success' else 'failed' end,
  coalesce(t.completed_at, t.updated_at, t.created_at)
from public.tasks t
where t.status in ('COMPLETED', 'CANCELLED')
  and not exists (
    select 1 from public.task_outcomes o
    where o.task_id = t.id
      and o.closed_at = coalesce(t.completed_at, t.updated_at, t.created_at)
  );

update public.tasks t
   set closed_at = coalesce(t.closed_at, t.completed_at, t.updated_at, t.created_at)
 where t.status in ('COMPLETED', 'CANCELLED')
   and t.closed_at is null;

-- Normalize explicit close/re-open fields before every insert/update.
create or replace function public.tasks_normalize_outcome()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    if new.status in ('COMPLETED', 'CANCELLED') then
      new.closed_at := coalesce(new.closed_at, new.completed_at, now());
      if new.status = 'COMPLETED' then
        new.completed_at := coalesce(new.completed_at, new.closed_at);
      end if;
    else
      new.closed_at := null;
      new.outcome_note := null;
    end if;
    return new;
  end if;

  if new.status in ('COMPLETED', 'CANCELLED') then
    if old.status not in ('COMPLETED', 'CANCELLED') then
      new.closed_at := coalesce(new.closed_at, now());
      if new.status = 'COMPLETED' then
        new.completed_at := coalesce(new.completed_at, new.closed_at);
      end if;
    else
      new.closed_at := coalesce(old.closed_at, new.closed_at);
      if new.status = 'COMPLETED' then
        new.completed_at := coalesce(new.completed_at, old.completed_at, new.closed_at);
      end if;
    end if;
  elsif old.status in ('COMPLETED', 'CANCELLED') then
    new.closed_at := null;
    new.outcome_note := null;
  end if;
  return new;
end;
$$;

drop trigger if exists tasks_normalize_outcome on public.tasks;
create trigger tasks_normalize_outcome
  before insert or update on public.tasks
  for each row execute function public.tasks_normalize_outcome();

-- Record a durable outcome row when a task enters (or changes) a closed state,
-- and sync later note edits on the latest outcome.
create or replace function public.tasks_record_outcome()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' and new.status in ('COMPLETED', 'CANCELLED') then
    insert into public.task_outcomes (user_id, task_id, outcome, closed_at, note)
    values (
      new.user_id,
      new.id,
      case when new.status = 'COMPLETED' then 'success' else 'failed' end,
      coalesce(new.closed_at, now()),
      new.outcome_note
    );
    return new;
  end if;

  if tg_op = 'UPDATE' then
    if old.status not in ('COMPLETED', 'CANCELLED') and new.status in ('COMPLETED', 'CANCELLED') then
      insert into public.task_outcomes (user_id, task_id, outcome, closed_at, note)
      values (
        new.user_id,
        new.id,
        case when new.status = 'COMPLETED' then 'success' else 'failed' end,
        coalesce(new.closed_at, now()),
        new.outcome_note
      );
    elsif old.status in ('COMPLETED', 'CANCELLED') and new.status in ('COMPLETED', 'CANCELLED') and old.status is distinct from new.status then
      update public.task_outcomes
         set outcome = case when new.status = 'COMPLETED' then 'success' else 'failed' end,
             closed_at = coalesce(new.closed_at, closed_at),
             note = new.outcome_note
       where id = (
         select id from public.task_outcomes
         where task_id = new.id
         order by closed_at desc, created_at desc
         limit 1
       );
    elsif old.status in ('COMPLETED', 'CANCELLED') and new.status in ('COMPLETED', 'CANCELLED')
          and new.outcome_note is distinct from old.outcome_note then
      update public.task_outcomes
         set note = new.outcome_note
       where id = (
         select id from public.task_outcomes
         where task_id = new.id
         order by closed_at desc, created_at desc
         limit 1
       );
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists tasks_record_outcome on public.tasks;
create trigger tasks_record_outcome
  after insert or update on public.tasks
  for each row execute function public.tasks_record_outcome();
