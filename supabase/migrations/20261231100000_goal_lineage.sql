-- Collapse carried-over goal chains into logical goal lineages.
--
-- A daily goal row remains a version snapshot (so edits, dates and statuses
-- stay in history), while `lineage_id` identifies the logical goal across
-- carries. Task links belong to that logical goal: consolidate existing
-- duplicate goal_tasks rows onto the latest ("tip") version of each lineage
-- so carrying over never repeats or drops task links.

alter table public.goals
  add column if not exists lineage_id uuid;

-- Backfill every existing goal with the root of its carried_from chain.
-- The path array guards against malformed cycles in historical data.
with recursive chain(id, ancestor_id, user_id, path) as (
  select g.id, g.id, g.user_id, array[g.id]
    from public.goals g
  union all
  select c.id, p.carried_from, c.user_id, c.path || p.carried_from
    from chain c
    join public.goals p
      on p.id = c.ancestor_id
     and p.user_id = c.user_id
   where p.carried_from is not null
     and not (p.carried_from = any(c.path))
),
roots as (
  select distinct on (c.id) c.id, c.ancestor_id
    from chain c
    join public.goals p
      on p.id = c.ancestor_id
     and p.user_id = c.user_id
   where p.carried_from is null
   order by c.id
)
update public.goals g
   set lineage_id = roots.ancestor_id
  from roots
 where g.id = roots.id
   and g.lineage_id is null;

update public.goals
   set lineage_id = id
 where lineage_id is null;

alter table public.goals
  alter column lineage_id set not null;

create index if not exists goals_user_lineage_idx on public.goals (user_id, lineage_id);

-- New versions inherit the logical goal; brand-new goals start their own lineage.
-- The trigger runs before insert so existing insert paths need not set it.
create or replace function public.goals_set_lineage_id()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.lineage_id is null and new.carried_from is not null then
    select g.lineage_id
      into new.lineage_id
      from public.goals g
     where g.id = new.carried_from
       and g.user_id = new.user_id;
  end if;
  if new.lineage_id is null then
    new.lineage_id := new.id;
  end if;
  return new;
end;
$$;

drop trigger if exists goals_set_lineage_id on public.goals;
create trigger goals_set_lineage_id
  before insert on public.goals
  for each row execute function public.goals_set_lineage_id();

-- One task link per logical goal: pick the tip version
-- (latest date, then latest created_at/id) for each lineage/task pair.
create temporary table _goal_tasks_canonical on commit drop as
select distinct on (gt.user_id, g.lineage_id, gt.task_id)
       gt.user_id,
       tip.id as goal_id,
       gt.task_id,
       gt.created_at
  from public.goal_tasks gt
  join public.goals g on g.id = gt.goal_id and g.user_id = gt.user_id
  join lateral (
    select g2.id
      from public.goals g2
     where g2.user_id = g.user_id
       and g2.lineage_id = g.lineage_id
     order by g2.date desc, g2.created_at desc, g2.id desc
     limit 1
  ) tip on true
 order by gt.user_id, g.lineage_id, gt.task_id, g.date desc, g.created_at desc, gt.created_at asc;

delete from public.goal_tasks;
insert into public.goal_tasks (user_id, goal_id, task_id, created_at)
select user_id, goal_id, task_id, created_at
  from _goal_tasks_canonical;

-- Marking any version done completes open tasks linked to its logical goal,
-- and marks metrics attached to the version being completed as before.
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
      join public.goals g on g.id = gt.goal_id
     where g.lineage_id = new.lineage_id
       and gt.user_id = new.user_id
       and gt.task_id = t.id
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
