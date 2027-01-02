-- =============================================================
-- Goonj Pass - Migration 006: Photo Booth Frames Table & Public-Read Storage Bucket
-- Run in Supabase SQL Editor AFTER 005_branch_student_data.sql.
-- Non-destructive & idempotent: safe to re-run; drops or deletes NO existing data.
-- =============================================================

-- 1. Photo frames metadata table (max 12 enforced in service layer; RLS on, zero policies)
create table if not exists public.photo_frames (
  id          bigint      generated always as identity primary key,
  name        text        not null check (char_length(trim(name)) between 1 and 120),
  frame_path  text        not null,
  thumb_path  text        not null,
  version     int         not null default 1 check (version >= 1),
  sort        int         not null default 0,
  active      boolean     not null default true,
  updated_by  text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create index if not exists idx_photo_frames_active_sort
  on public.photo_frames (active, sort, id);

alter table public.photo_frames enable row level security;

-- 2. Explicit table & sequence grants: service_role only (lesson of migration 004)
revoke all on table public.photo_frames from public, anon, authenticated;
grant select, insert, update, delete on table public.photo_frames to service_role;

revoke all on all sequences in schema public from public, anon, authenticated;
grant usage, select on all sequences in schema public to service_role;

-- 3. Public-read storage bucket `frames`:
--    - 512 KiB (524288 bytes) max file size
--    - WebP and PNG only (alpha channel preserved for 9:16 1080x1920 overlays)
--    - Zero storage.objects write policies for anon/authenticated; uploads use service_role signed URLs only
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'frames',
  'frames',
  true,
  524288,
  array['image/webp', 'image/png']
)
on conflict (id) do update set
  public             = excluded.public,
  file_size_limit    = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;
