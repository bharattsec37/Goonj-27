-- =============================================================
-- Goonj Pass - Migration 008: Homepage Content Management & 20-Revision History
-- Run in Supabase SQL Editor AFTER 007_event_photo_drive.sql.
-- Non-destructive & idempotent: safe to re-run; drops or deletes NO existing data.
-- =============================================================

-- 1. Published homepage content (one row per event; RLS on, zero policies)
create table if not exists public.site_content (
  event_id    bigint      primary key references public.events(id) on delete cascade,
  content     jsonb       not null default '{}'::jsonb check (jsonb_typeof(content) = 'object'),
  version     int         not null default 1 check (version >= 1),
  updated_by  text        not null,
  updated_at  timestamptz not null default now()
);

alter table public.site_content enable row level security;

-- 2. Revision history (keeps the latest 20 snapshots per event; RLS on, zero policies)
create table if not exists public.site_content_revisions (
  id          bigint      generated always as identity primary key,
  event_id    bigint      not null references public.events(id) on delete cascade,
  version     int         not null check (version >= 1),
  content     jsonb       not null check (jsonb_typeof(content) = 'object'),
  saved_by    text        not null,
  saved_at    timestamptz not null default now(),
  unique (event_id, version)
);

create index if not exists idx_site_content_revisions_event_ver
  on public.site_content_revisions (event_id, version desc);

alter table public.site_content_revisions enable row level security;

-- 3. Explicit table & sequence grants: service_role only (lesson of migration 004)
revoke all on table public.site_content           from public, anon, authenticated;
revoke all on table public.site_content_revisions from public, anon, authenticated;

grant select, insert, update, delete on table public.site_content           to service_role;
grant select, insert, update, delete on table public.site_content_revisions to service_role;

revoke all on all sequences in schema public from public, anon, authenticated;
grant usage, select on all sequences in schema public to service_role;

-- 4. Atomic publish / revert / reset RPC keeping the latest 20 revisions per event (R16).
--    Acquires FOR UPDATE lock on public.events before computing v_next_ver so parallel
--    publishes serialize cleanly without unique (event_id, version) collisions.
create or replace function public.publish_site_content(
  p_event_id   bigint,
  p_content    jsonb,
  p_admin_id   text,
  p_admin_name text,
  p_action     text default 'PUBLISH_SITE_CONTENT'
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_next_ver int;
begin
  if jsonb_typeof(p_content) <> 'object' then
    return jsonb_build_object('ok', false, 'code', 'VALIDATION_ERROR', 'message', 'Content must be a JSON object.');
  end if;

  -- Lock event row to serialize concurrent version allocation per event
  perform 1
  from public.events
  where id = p_event_id
  for update;

  if not found then
    return jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', 'Event not found.');
  end if;

  select coalesce(max(version), 0) + 1 into v_next_ver
  from (
    select version from public.site_content where event_id = p_event_id
    union all
    select version from public.site_content_revisions where event_id = p_event_id
  ) v;

  insert into public.site_content (event_id, content, version, updated_by, updated_at)
  values (p_event_id, p_content, v_next_ver, p_admin_name, now())
  on conflict (event_id) do update set
    content    = excluded.content,
    version    = excluded.version,
    updated_by = excluded.updated_by,
    updated_at = excluded.updated_at;

  insert into public.site_content_revisions (event_id, version, content, saved_by, saved_at)
  values (p_event_id, v_next_ver, p_content, p_admin_name, now());

  -- Retain only the 20 newest revisions for this event
  delete from public.site_content_revisions
  where event_id = p_event_id
    and id not in (
      select id
      from public.site_content_revisions
      where event_id = p_event_id
      order by version desc
      limit 20
    );

  insert into public.audit_log (admin_id, admin_name, action, detail)
  values (
    p_admin_id,
    p_admin_name,
    coalesce(nullif(trim(p_action), ''), 'PUBLISH_SITE_CONTENT'),
    jsonb_build_object('event_id', p_event_id, 'version', v_next_ver)
  );

  return jsonb_build_object(
    'ok',         true,
    'event_id',   p_event_id,
    'version',    v_next_ver,
    'updated_by', p_admin_name,
    'updated_at', now()
  );
end;
$$;

revoke all on function public.publish_site_content(bigint, jsonb, text, text, text)
  from public, anon, authenticated;

grant execute on function public.publish_site_content(bigint, jsonb, text, text, text)
  to service_role;
