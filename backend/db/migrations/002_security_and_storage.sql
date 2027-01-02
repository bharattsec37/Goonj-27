-- =============================================================
-- Goonj Pass - Migration 002: Function Lockdown, pgcrypto Path & Gallery Bucket
-- Run in Supabase SQL Editor AFTER 001_init.sql.
-- Safe, additive & idempotent: modifies privileges, search_path, and storage bucket config only.
-- =============================================================

-- 1. Revoke default PUBLIC / anon / authenticated execution on every function
--    in the public schema so PostgREST (/rest/v1/rpc/*) never exposes SECURITY DEFINER
--    routines to publishable/anon or authenticated tokens.
revoke all on all functions in schema public from public, anon, authenticated;

revoke all on function public.normalize_roll(text)                         from public, anon, authenticated;
revoke all on function public.register_student(bigint, text, text, text)   from public, anon, authenticated;
revoke all on function public.recover_pass(text, text, bigint)             from public, anon, authenticated;
revoke all on function public.approve_waiting(uuid, text, text)            from public, anon, authenticated;
revoke all on function public.mark_attended(text, text, text)              from public, anon, authenticated;
revoke all on function public.lookup_pass(text)                            from public, anon, authenticated;
revoke all on function public.set_pass_limit(bigint, int, text, text)      from public, anon, authenticated;
revoke all on function public.reset_pass(text, bigint, text, text)         from public, anon, authenticated;

-- 2. Grant execution strictly to service_role (used only by backend server code).
grant execute on function public.normalize_roll(text)                       to service_role;
grant execute on function public.register_student(bigint, text, text, text) to service_role;
grant execute on function public.recover_pass(text, text, bigint)           to service_role;
grant execute on function public.approve_waiting(uuid, text, text)          to service_role;
grant execute on function public.mark_attended(text, text, text)            to service_role;
grant execute on function public.lookup_pass(text)                          to service_role;
grant execute on function public.set_pass_limit(bigint, int, text, text)    to service_role;
grant execute on function public.reset_pass(text, bigint, text, text)       to service_role;

-- 3. Lock default privileges so any future function created in public is also
--    closed to PUBLIC, anon, and authenticated automatically.
alter default privileges in schema public
  revoke execute on functions from public, anon, authenticated;

alter default privileges in schema public
  grant execute on functions to service_role;

-- 4. Supabase installs pgcrypto under the "extensions" schema. Include "extensions"
--    in register_student's search_path so gen_random_bytes(16) resolves cleanly.
alter function public.register_student(bigint, text, text, text)
  set search_path = public, extensions;

-- 5. Create (or enforce limits on) the public gallery storage bucket:
--    256 KiB max file size (262144 bytes) and image-only MIME types.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'gallery',
  'gallery',
  true,
  262144,
  array['image/webp', 'image/jpeg', 'image/png']
)
on conflict (id) do update set
  public             = excluded.public,
  file_size_limit    = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;
