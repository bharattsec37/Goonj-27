-- =============================================================
-- Goonj Pass - Migration 007: Event Photo Drive Columns & Legacy Link Deprecation
-- Run in Supabase SQL Editor AFTER 006_photo_frames.sql.
-- Non-destructive & idempotent: safe to re-run; drops or deletes NO existing data.
-- =============================================================

-- 1. Two nullable Google Drive URL columns on public.events (F5 / R15)
alter table public.events
  add column if not exists upload_drive_url text,
  add column if not exists main_drive_url   text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'chk_events_upload_drive_url') then
    alter table public.events
      add constraint chk_events_upload_drive_url
      check (
        upload_drive_url is null
        or upload_drive_url ~ '^https://(drive|docs)\.google\.com/'
      );
  end if;

  if not exists (select 1 from pg_constraint where conname = 'chk_events_main_drive_url') then
    alter table public.events
      add constraint chk_events_main_drive_url
      check (
        main_drive_url is null
        or main_drive_url ~ '^https://(drive|docs)\.google\.com/'
      );
  end if;
end;
$$;

-- 2. Gallery enhancements:
--    - deprecated: marks pre-existing generic kind='link' rows without deleting them so admins
--      can view & copy them into the new Event Photo Drive settings.
--    - show_on_homepage: flags gallery photos selected to appear on the public Landing page (F6).
alter table public.gallery_items
  add column if not exists deprecated       boolean not null default false,
  add column if not exists show_on_homepage boolean not null default false;

create index if not exists idx_gallery_homepage
  on public.gallery_items (show_on_homepage, sort)
  where kind = 'photo' and deprecated = false;

-- Idempotent non-destructive backfill: mark legacy Drive link items deprecated
update public.gallery_items
set deprecated = true
where kind = 'link'
  and deprecated = false;
