-- Tasks ↔ goals links and one-directional completion propagation (#29).
--
-- Tasks stay CalDAV/VTODO-compliant promises/responsibilities; goals stay
-- falsifiable daily agenda hypotheses. Many tasks can support many goals, so
-- linking uses a join table with owner-only RLS.
--
-- Completion flows in one direction only:
--   goal marked done -> linked open tasks become COMPLETED,
--                       linked metric rows get goal_completed_at stamped.
-- Tasks/metrics never change a goal's status automatically (that requires
-- subjective human assessment of the goal's falsifiable criterion).

create table if not exists public.goal_tasks (
  user_id uuid not null references auth.users(id) on delete cascade,
  goal_id uuid not null references public.goals(id) on delete cascade,
  task_id uuid not null references public.tasks(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (goal_id, task_id)
);

create index if not exists goal_tasks_user_goal_idx on public.goal_tasks (user_id, goal_id);
create index if not exists goal_tasks_user_task_idx on public.goal_tasks (user_id, task_id);
create index if not exists goal_tasks_task_idx on public.goal_tasks (task_id);

alter table public.goal_tasks enable row level security;

create policy "goal_tasks_select_own" on public.goal_tasks
  for select using (auth.uid() = user_id);

create policy "goal_tasks_insert_own" on public.goal_tasks
  for insert with check (
    auth.uid() = user_id
    and exists (
      select 1 from public.goals g
      where g.id = goal_id and g.user_id = auth.uid()
    )
    and exists (
      select 1 from public.tasks t
      where t.id = task_id and t.user_id = auth.uid()
    )
  );

create policy "goal_tasks_update_own" on public.goal_tasks
  for update using (auth.uid() = user_id) with check (
    auth.uid() = user_id
    and exists (
      select 1 from public.goals g
      where g.id = goal_id and g.user_id = auth.uid()
    )
    and exists (
      select 1 from public.tasks t
      where t.id = task_id and t.user_id = auth.uid()
    )
  );

create policy "goal_tasks_delete_own" on public.goal_tasks
  for delete using (auth.uid() = user_id);

-- Metric observations linked to a goal (metrics.goal_id) get a completion
-- marker when the goal is done. Numeric values are never invented/changed.
alter table public.metrics
  add column if not exists goal_completed_at timestamptz;

create or replace function public.propagate_goal_completion()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if (
    (tg_op = 'INSERT' and new.status = 'done')
    or (tg_op = 'UPDATE' and new.status = 'done' and old.status is distinct from 'done')
  ) then
    update public.tasks t
       set done = true,
           status = 'COMPLETED',
           percent_complete = 100,
           completed_at = coalesce(t.completed_at, now()),
           sequence = coalesce(t.sequence, 0) + 1
      from public.goal_tasks gt
     where gt.goal_id = new.id
       and gt.task_id = t.id
       and gt.user_id = new.user_id
       and t.user_id = new.user_id
       and t.status in ('NEEDS-ACTION', 'IN-PROCESS');

    update public.metrics
       set goal_completed_at = now()
     where user_id = new.user_id
       and goal_id = new.id;
  elsif tg_op = 'UPDATE' and old.status = 'done' and new.status is distinct from 'done' then
    update public.metrics
       set goal_completed_at = null
     where user_id = new.user_id
       and goal_id = new.id;
  end if;
  return new;
end;
$$;

drop trigger if exists goals_propagate_completion on public.goals;
create trigger goals_propagate_completion
  after insert or update of status on public.goals
  for each row execute function public.propagate_goal_completion();
