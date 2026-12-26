-- Delegated / machine execution time tracking (#33).
--
-- Additive ledger per task: the owner's own time and time spent by machines
-- (and later people) are kept as tree nodes connected by delegation requests
-- (`parent_execution_id`). Hierarchy is created purely by making a request;
-- no organization chart, contacts or multi-user permissions are added here.
--
-- Privacy: only timing, status, actor label, origin and an optional short note
-- are stored. Never store commands, prompts, outputs, environment variables or
-- secrets in this table.
--
-- `automation_tokens` stores only SHA-256 hashes of browser-generated bearer
-- tokens (never the raw token), scoped to one owner and revocable/rotatable.

create table if not exists public.task_executions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  task_id uuid not null references public.tasks(id) on delete cascade,
  parent_execution_id uuid references public.task_executions(id) on delete cascade,
  origin text not null default 'internal' check (origin in ('external_request', 'internal', 'delegation')),
  actor_type text not null default 'machine' check (actor_type in ('self', 'machine', 'person')),
  actor_label text check (actor_label is null or char_length(actor_label) <= 80),
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  status text not null default 'running' check (status in ('running', 'completed', 'failed', 'cancelled')),
  source text not null default 'manual' check (source in ('manual', 'api', 'cli')),
  external_id text check (external_id is null or char_length(external_id) between 1 and 200),
  note text check (note is null or char_length(note) <= 2000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint task_executions_interval_check check (
    (status = 'running' and ended_at is null)
    or (status <> 'running' and ended_at is not null and ended_at >= started_at)
  ),
  constraint task_executions_not_own_parent check (parent_execution_id is null or parent_execution_id <> id),
  constraint task_executions_self_is_root check (actor_type <> 'self' or parent_execution_id is null),
  constraint task_executions_origin_matches_parent check (
    (parent_execution_id is null and origin <> 'delegation')
    or (parent_execution_id is not null and origin = 'delegation')
  )
);

create index if not exists task_executions_user_task_started_idx
  on public.task_executions (user_id, task_id, started_at);
create index if not exists task_executions_user_started_idx
  on public.task_executions (user_id, started_at desc);
create index if not exists task_executions_parent_idx
  on public.task_executions (parent_execution_id);
create index if not exists task_executions_actor_idx
  on public.task_executions (user_id, actor_type, actor_label, started_at);
create unique index if not exists task_executions_user_external_idx
  on public.task_executions (user_id, external_id)
  where external_id is not null;

drop trigger if exists task_executions_set_updated_at on public.task_executions;
create trigger task_executions_set_updated_at
  before update on public.task_executions
  for each row execute function public.set_updated_at();

-- Enforce ownership/tree integrity even for service-role inserts/updates.
create or replace function public.validate_task_execution()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  parent public.task_executions%rowtype;
begin
  if not exists (
    select 1 from public.tasks t
    where t.id = new.task_id and t.user_id = new.user_id
  ) then
    raise exception 'task not found for user';
  end if;

  if new.actor_label is not null then
    new.actor_label := nullif(btrim(new.actor_label), '');
  end if;
  if new.external_id is not null then
    new.external_id := nullif(btrim(new.external_id), '');
  end if;
  if new.note is not null then
    new.note := nullif(btrim(new.note), '');
  end if;

  if new.parent_execution_id is not null then
    select * into parent from public.task_executions where id = new.parent_execution_id;
    if not found then
      raise exception 'parent execution not found';
    end if;
    if parent.user_id <> new.user_id then
      raise exception 'parent execution belongs to another user';
    end if;
    if parent.task_id <> new.task_id then
      raise exception 'parent execution belongs to another task';
    end if;
    if parent.actor_type = 'self' then
      raise exception 'self time cannot have child delegations';
    end if;
    if new.parent_execution_id = new.id then
      raise exception 'execution cannot be its own parent';
    end if;
    if tg_op = 'UPDATE' and new.parent_execution_id is distinct from old.parent_execution_id then
      if exists (
        with recursive ancestors as (
          select id, parent_execution_id
            from public.task_executions
           where id = new.parent_execution_id
          union all
          select e.id, e.parent_execution_id
            from public.task_executions e
            join ancestors a on e.id = a.parent_execution_id
        )
        select 1 from ancestors where id = new.id
      ) then
        raise exception 'execution parent cycle';
      end if;
    end if;
  end if;

  if new.parent_execution_id is not null and new.origin <> 'delegation' then
    raise exception 'child executions must have origin delegation';
  end if;
  if new.parent_execution_id is null and new.origin = 'delegation' then
    raise exception 'delegation origin requires a parent execution';
  end if;
  if new.actor_type = 'self' and new.parent_execution_id is not null then
    raise exception 'self time must be a root execution';
  end if;

  return new;
end;
$$;

revoke all on function public.validate_task_execution() from public;

drop trigger if exists task_executions_validate on public.task_executions;
create trigger task_executions_validate
  before insert or update of user_id, task_id, parent_execution_id, actor_type, actor_label, origin, external_id, note
  on public.task_executions
  for each row execute function public.validate_task_execution();

alter table public.task_executions enable row level security;

create policy "task_executions_select_own" on public.task_executions
  for select using (auth.uid() = user_id);

create policy "task_executions_insert_own" on public.task_executions
  for insert with check (
    auth.uid() = user_id
    and exists (
      select 1 from public.tasks t
      where t.id = task_id and t.user_id = auth.uid()
    )
    and (
      parent_execution_id is null
      or exists (
        select 1 from public.task_executions p
        where p.id = parent_execution_id
          and p.user_id = auth.uid()
          and p.task_id = task_id
      )
    )
  );

create policy "task_executions_update_own" on public.task_executions
  for update using (auth.uid() = user_id) with check (
    auth.uid() = user_id
    and exists (
      select 1 from public.tasks t
      where t.id = task_id and t.user_id = auth.uid()
    )
    and (
      parent_execution_id is null
      or exists (
        select 1 from public.task_executions p
        where p.id = parent_execution_id
          and p.user_id = auth.uid()
          and p.task_id = task_id
      )
    )
  );

create policy "task_executions_delete_own" on public.task_executions
  for delete using (auth.uid() = user_id);

create table if not exists public.automation_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  label text not null default 'automation' check (char_length(btrim(label)) between 1 and 80),
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  enabled boolean not null default true,
  created_at timestamptz not null default now(),
  rotated_at timestamptz,
  last_used_at timestamptz
);

create index if not exists automation_tokens_user_idx
  on public.automation_tokens (user_id, created_at desc);

alter table public.automation_tokens enable row level security;

create policy "automation_tokens_select_own" on public.automation_tokens
  for select using (auth.uid() = user_id);
create policy "automation_tokens_insert_own" on public.automation_tokens
  for insert with check (auth.uid() = user_id);
create policy "automation_tokens_update_own" on public.automation_tokens
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "automation_tokens_delete_own" on public.automation_tokens
  for delete using (auth.uid() = user_id);
