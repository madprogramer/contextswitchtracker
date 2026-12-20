-- Share-link attachment downloads (#22 phase 5).
-- Per-link choice for photo metadata (EXIF/GPS): share links default to
-- stripping metadata server-side; archive exports default to including it.

alter table public.calendar_shares
  add column if not exists include_exif boolean not null default false;
