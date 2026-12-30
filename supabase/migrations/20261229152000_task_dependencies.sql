-- Task precedence dependencies (RFC 9253 RELATED-TO projection).
--
-- Distinct from decomposition (`tasks.parent_id`) and goal alignment
-- (`goal_tasks`): `task_dependencies` is an ordered edge where
--   task_id (dependent / blocked)  depends on  depends_on_task_id (prerequisite).
--
-- - kind: 'hard' blocks readiness until the prerequisite is successfully
--   COMPLETED (and not archived); 'soft' is advisory only.
-- - Only COMPLETED satisfies hard; failed/cancelled/archived/missing does not
--   silently satisfy. `waived_at` is an explicit audit-preserving waiver, and
--   deleting the edge is the explicit unlink.
-- - No self-edges and no cycles (enforced below with a trigger).
-- - Derived blocked state is computed in app helpers; no non-standard VTODO
--   STATUS is introduced.
-- - iCalendar export/import uses standard RELATED-TO;RELTYPE=DEPENDS-ON on the
--   dependent component and RELATED-TO;RELTYPE=FINISHTOSTART on the
--   predecessor component pointing to the successor (RFC 9253 section 4/5/9.1).

create table if not exists public.task_dependencies (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  task_id uuid not null references public.tasks(id) on delete cascade,
  depends_on_task_id uuid not null references public.tasks(id) on delete cascade,
  kind text not null default 'hard' check (kind in ('hard', 'soft')),
  note text,
  waived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint task_dependencies_no_self check (task_id <> depends_on_task_id),
  constraint task_dependencies_pair_key unique (task_id, depends_on_task_id)
);

create index if not exists task_dependencies_user_task_idx
  on public.task_dependencies (user_id, task_id);
create index if not exists task_dependencies_user_prereq_idx
  on public.task_dependencies (user_id, depends_on_task_id);
create index if not exists task_dependencies_task_idx
  on public.task_dependencies (task_id);
create index if not exists task_dependencies_prereq_idx
  on public.task_dependencies (depends_on_task_id);

alter table public.task_dependencies enable row level security;

drop policy if exists "task_dependencies_select_own" on public.task_dependencies;
create policy "task_dependencies_select_own" on public.task_dependencies
  for select using (auth.uid() = user_id);

drop policy if exists "task_dependencies_insert_own" on public.task_dependencies;
create policy "task_dependencies_insert_own" on public.task_dependencies
  for insert with check (
    auth.uid() = user_id
    and exists (
      select 1 from public.tasks t
      where t.id = task_id and t.user_id = auth.uid()
    )
    and exists (
      select 1 from public.tasks t
      where t.id = depends_on_task_id and t.user_id = auth.uid()
    )
  );

drop policy if exists "task_dependencies_update_own" on public.task_dependencies;
create policy "task_dependencies_update_own" on public.task_dependencies
  for update using (auth.uid() = user_id) with check (
    auth.uid() = user_id
    and exists (
      select 1 from public.tasks t
      where t.id = task_id and t.user_id = auth.uid()
    )
    and exists (
      select 1 from public.tasks t
      where t.id = depends_on_task_id and t.user_id = auth.uid()
    )
  );

drop policy if exists "task_dependencies_delete_own" on public.task_dependencies;
create policy "task_dependencies_delete_own" on public.task_dependencies
  for delete using (auth.uid() = user_id);

-- Validate same-owner tasks and prevent dependency cycles at the database
-- boundary (not only in UI/API code). SECURITY DEFINER so recursive checks see
-- the owner's edge graph regardless of caller query shape.
create or replace function public.task_dependencies_validate()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.task_id = new.depends_on_task_id then
    raise exception 'A task cannot depend on itself' using errcode = '23514';
  end if;

  if not exists (
    select 1 from public.tasks t
    where t.id = new.task_id and t.user_id = new.user_id
  ) or not exists (
    select 1 from public.tasks t
    where t.id = new.depends_on_task_id and t.user_id = new.user_id
  ) then
    raise exception 'Dependency tasks must belong to the same owner' using errcode = '23514';
  end if;

  if exists (
    with recursive reachable(task_id) as (
      select new.depends_on_task_id
      union
      select d.depends_on_task_id
        from public.task_dependencies d
        join reachable r on d.task_id = r.task_id
       where d.id is distinct from new.id
    )
    select 1 from reachable where task_id = new.task_id
  ) then
    raise exception 'Dependency would create a cycle' using errcode = '23514';
  end if;

  if tg_op = 'UPDATE' then
    new.updated_at := now();
  end if;
  return new;
end;
$$;

drop trigger if exists task_dependencies_validate on public.task_dependencies;
create trigger task_dependencies_validate
  before insert or update on public.task_dependencies
  for each row execute function public.task_dependencies_validate();
