-- Sharing identity & privacy preferences (#32 follow-up).
--
-- Stored per user (not cookies) so server-side share links can apply the same
-- title prefix and event-merging window as client-side exports.
-- RLS: existing user_settings_select_own / insert_own / update_own / delete_own
-- already scope every row to auth.uid().

alter table public.user_settings
  add column if not exists display_name text not null default '',
  add column if not exists merge_window_minutes integer not null default 30;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'user_settings_display_name_len') then
    alter table public.user_settings add constraint user_settings_display_name_len
      check (char_length(display_name) <= 80);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'user_settings_merge_window_range') then
    alter table public.user_settings add constraint user_settings_merge_window_range
      check (merge_window_minutes between 15 and 60);
  end if;
end $$;
