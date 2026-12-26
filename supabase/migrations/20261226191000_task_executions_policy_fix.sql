-- Fix `task_executions` insert/update policies: the parent subquery referenced
-- `task_id` / `parent_execution_id` unqualified, which PostgreSQL resolved to
-- the inner `p.*` columns instead of the new row.
--
-- Parent ownership, same-task, self-root and cycle checks are enforced by the
-- `validate_task_execution` BEFORE trigger (security definer). RLS only needs
-- to scope rows to the owner and their own task.

drop policy if exists "task_executions_insert_own" on public.task_executions;
drop policy if exists "task_executions_update_own" on public.task_executions;

create policy "task_executions_insert_own" on public.task_executions
  for insert with check (
    auth.uid() = user_id
    and exists (
      select 1 from public.tasks t
      where t.id = task_executions.task_id and t.user_id = auth.uid()
    )
  );

create policy "task_executions_update_own" on public.task_executions
  for update using (auth.uid() = user_id) with check (
    auth.uid() = user_id
    and exists (
      select 1 from public.tasks t
      where t.id = task_executions.task_id and t.user_id = auth.uid()
    )
  );
