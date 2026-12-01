-- Add category/grouping to tags
alter table public.tags add column if not exists category text;

create index if not exists tags_user_category_idx on public.tags (user_id, category);
