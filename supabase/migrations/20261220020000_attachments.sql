-- Photo / file attachments for tasks, events and goals.
-- Binary originals (EXIF preserved) + client-generated thumb/display derivatives live in a
-- private Supabase Storage bucket; metadata and RLS live here.

create table if not exists public.attachments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  task_id uuid references public.tasks(id) on delete cascade,
  event_id uuid references public.events(id) on delete cascade,
  goal_id uuid references public.goals(id) on delete cascade,
  storage_path text not null unique,
  thumb_path text,
  display_path text,
  file_name text not null,
  mime_type text not null,
  size_bytes bigint not null check (size_bytes > 0),
  thumb_bytes bigint,
  display_bytes bigint,
  width int,
  height int,
  created_at timestamptz not null default now(),
  check (num_nonnulls(task_id, event_id, goal_id) = 1)
);

create index if not exists attachments_user_created_idx on public.attachments (user_id, created_at desc);
create index if not exists attachments_task_idx on public.attachments (task_id);
create index if not exists attachments_event_idx on public.attachments (event_id);
create index if not exists attachments_goal_idx on public.attachments (goal_id);

alter table public.attachments enable row level security;

drop policy if exists "attachments_select_own" on public.attachments;
create policy "attachments_select_own" on public.attachments
  for select to authenticated
  using (user_id = auth.uid());

drop policy if exists "attachments_insert_own" on public.attachments;
create policy "attachments_insert_own" on public.attachments
  for insert to authenticated
  with check (
    user_id = auth.uid()
    and (
      (task_id is not null and exists (
        select 1 from public.tasks t where t.id = attachments.task_id and t.user_id = auth.uid()
      ))
      or (event_id is not null and exists (
        select 1 from public.events e where e.id = attachments.event_id and e.user_id = auth.uid()
      ))
      or (goal_id is not null and exists (
        select 1 from public.goals g where g.id = attachments.goal_id and g.user_id = auth.uid()
      ))
    )
  );

drop policy if exists "attachments_update_own" on public.attachments;
create policy "attachments_update_own" on public.attachments
  for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

drop policy if exists "attachments_delete_own" on public.attachments;
create policy "attachments_delete_own" on public.attachments
  for delete to authenticated
  using (user_id = auth.uid());

-- Private bucket: images + PDF, 10 MB/file (client also checks 500 MB/user quota).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'attachments',
  'attachments',
  false,
  10485760,
  array['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'application/pdf']
)
on conflict (id) do update set
  public = false,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- Storage object policies: every user only reaches files under their own uid folder.
drop policy if exists "attachments_insert_own_folder" on storage.objects;
create policy "attachments_insert_own_folder" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'attachments'
    and (storage.foldername(name))[1] = (select auth.jwt()->>'sub')
  );

drop policy if exists "attachments_select_own" on storage.objects;
create policy "attachments_select_own" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'attachments'
    and (storage.foldername(name))[1] = (select auth.jwt()->>'sub')
  );

drop policy if exists "attachments_delete_own" on storage.objects;
create policy "attachments_delete_own" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'attachments'
    and (storage.foldername(name))[1] = (select auth.jwt()->>'sub')
  );
