-- Tokenized data export for scripts / AI data-processing.
-- One secret token per user; GET /api/export/<token> returns a JSON bundle of the user's data.

create table if not exists public.export_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users(id) on delete cascade,
  token text not null unique,
  enabled boolean not null default true,
  created_at timestamptz not null default now(),
  rotated_at timestamptz
);

create index if not exists export_tokens_token_idx on public.export_tokens (token);

alter table public.export_tokens enable row level security;

create policy "export_tokens_select_own" on public.export_tokens
  for select using (auth.uid() = user_id);
create policy "export_tokens_insert_own" on public.export_tokens
  for insert with check (auth.uid() = user_id);
create policy "export_tokens_update_own" on public.export_tokens
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "export_tokens_delete_own" on public.export_tokens
  for delete using (auth.uid() = user_id);
