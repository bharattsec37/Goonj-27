-- =============================================================
-- Goonj Pass - Migration 009: Tracked Import Sessions, Schema Safety Net,
-- Single-Privilege Audit RPCs, Dashboard Single-RPC & Performance Indexes
-- Run in Supabase SQL Editor AFTER migrations 001 through 008.
-- Non-destructive & idempotent: safe to re-run; drops or deletes NO existing data.
-- =============================================================

-- -----------------------------------------
-- 1. TRACKED IMPORT SESSIONS TABLE & PERFORMANCE INDEXES
-- -----------------------------------------
create table if not exists public.import_sessions (
  import_id        text        primary key check (char_length(trim(import_id)) between 8 and 80),
  event_id         bigint      not null references public.events(id) on delete cascade,
  branch_id        bigint      not null references public.branches(id) on delete cascade,
  expected_rows    int         not null check (expected_rows > 0),
  batches_received int         not null default 0 check (batches_received >= 0),
  rows_tagged      int         not null default 0 check (rows_tagged >= 0),
  status           text        not null default 'open' check (status in ('open', 'finalized')),
  created_at       timestamptz not null default now(),
  finalized_at     timestamptz
);

create index if not exists idx_import_sessions_event_branch
  on public.import_sessions (event_id, branch_id, created_at desc);

alter table public.import_sessions enable row level security;

revoke all on table public.import_sessions from public, anon, authenticated;
grant select, insert, update, delete on table public.import_sessions to service_role;

revoke all on all sequences in schema public from public, anon, authenticated;
grant usage, select on all sequences in schema public to service_role;

alter table public.roll_master
  add column if not exists import_id text;

create index if not exists idx_roll_master_event_branch_roll
  on public.roll_master (event_id, branch_id, roll_no);

create index if not exists idx_roll_master_event_import_id
  on public.roll_master (event_id, branch_id, import_id);

create index if not exists idx_reg_event_status
  on public.registrations (event_id, status);

create index if not exists idx_audit_log_at_id
  on public.audit_log (at desc, id desc);

-- -----------------------------------------
-- 2. CONFLICT PREVIEW RPC
-- -----------------------------------------
create or replace function public.preview_branch_conflicts(
  p_event_id  bigint,
  p_branch_id bigint,
  p_rolls     text[]
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_conflict_rolls int   := 0;
  v_conflict_regs  int   := 0;
  v_conflict_list  jsonb := '[]'::jsonb;
  v_branch_regs    int   := 0;
  v_branch_master  int   := 0;
begin
  select count(*)::int into v_branch_master
  from public.roll_master
  where event_id = p_event_id and branch_id = p_branch_id;

  select count(*)::int into v_branch_regs
  from public.registrations
  where event_id = p_event_id and branch_id = p_branch_id;

  if p_rolls is not null and coalesce(array_length(p_rolls, 1), 0) > 0 then
    select
      count(*)::int,
      count(r.id)::int,
      coalesce(jsonb_agg(rm.roll_no order by rm.roll_no), '[]'::jsonb)
    into v_conflict_rolls, v_conflict_regs, v_conflict_list
    from public.roll_master rm
    left join public.registrations r
      on r.event_id = rm.event_id and r.roll_no = rm.roll_no
    where rm.event_id = p_event_id
      and rm.roll_no = any(p_rolls)
      and rm.branch_id is not null
      and rm.branch_id <> p_branch_id;
  end if;

  return jsonb_build_object(
    'ok',                     true,
    'conflict_rolls',         v_conflict_rolls,
    'conflict_registrations', v_conflict_regs,
    'conflicting_roll_nos',   v_conflict_list,
    'branch_in_master',       v_branch_master,
    'branch_registered',      v_branch_regs
  );
end;
$$;

-- -----------------------------------------
-- 3. SESSION-TRACKED import_branch_rolls, finalize_branch_import & clear_branch_rolls
--    - Legacy single-call p_mode = 'replace' is REMOVED.
--    - Accepted modes:
--        'merge'
--        'replace_batch:<import_id>:<expected_rows>'
--    - import_branch_rolls records every batch in public.import_sessions.
--    - finalize_branch_import REFUSES unless the session exists, is open,
--      expected_rows > 0, and rows tagged in roll_master equal expected_rows.
--      A second call on an already-finalized session is a safe no-op.
--    - Registered roll_master rows are NEVER deleted (recover_pass requires roll_master.name).
-- -----------------------------------------
create or replace function public.import_branch_rolls(
  p_event_id    bigint,
  p_branch_id   bigint,
  p_mode        text,
  p_rows        jsonb,
  p_force_move  boolean,
  p_admin_id    text,
  p_admin_name  text
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_branch          public.branches%rowtype;
  v_session         public.import_sessions%rowtype;
  v_existing        public.roll_master%rowtype;
  v_other_name      text;
  v_item            jsonb;
  v_raw_roll        text;
  v_roll            text;
  v_name            text;
  v_year            text;
  v_section         text;
  v_extra           jsonb;
  v_mode_rest       text;
  v_sep_pos         int;
  v_expected_txt    text;
  v_import_id       text := null;
  v_expected_rows   int  := null;
  v_tagged_total    int  := 0;
  v_added           int  := 0;
  v_updated         int  := 0;
  v_unchanged       int  := 0;
  v_conflicts       jsonb := '[]'::jsonb;
  v_invalid         jsonb := '[]'::jsonb;
begin
  if p_mode like 'replace_batch:%' then
    v_mode_rest := substr(p_mode, 15);
    v_sep_pos   := strpos(v_mode_rest, ':');
    if v_sep_pos <= 1 then
      return jsonb_build_object(
        'ok', false,
        'code', 'VALIDATION_ERROR',
        'message', 'Replace batch mode must be replace_batch:<import_id>:<expected_rows>.'
      );
    end if;

    v_import_id    := trim(substr(v_mode_rest, 1, v_sep_pos - 1));
    v_expected_txt := trim(substr(v_mode_rest, v_sep_pos + 1));

    if v_import_id !~ '^[A-Za-z0-9_-]{8,80}$' then
      return jsonb_build_object(
        'ok', false,
        'code', 'VALIDATION_ERROR',
        'message', 'import_id must be 8-80 alphanumeric, underscore, or hyphen characters.'
      );
    end if;

    if v_expected_txt !~ '^[0-9]{1,6}$' then
      return jsonb_build_object(
        'ok', false,
        'code', 'VALIDATION_ERROR',
        'message', 'expected_rows must be a positive integer.'
      );
    end if;

    v_expected_rows := v_expected_txt::int;
    if v_expected_rows <= 0 then
      return jsonb_build_object(
        'ok', false,
        'code', 'VALIDATION_ERROR',
        'message', 'expected_rows must be greater than 0.'
      );
    end if;
  elsif p_mode = 'replace' then
    return jsonb_build_object(
      'ok', false,
      'code', 'VALIDATION_ERROR',
      'message', 'Legacy single-call replace mode has been removed. Use replace_batch:<import_id>:<expected_rows> and finalize_branch_import.'
    );
  elsif p_mode <> 'merge' then
    return jsonb_build_object(
      'ok', false,
      'code', 'VALIDATION_ERROR',
      'message', 'Mode must be merge or replace_batch:<import_id>:<expected_rows>.'
    );
  end if;

  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 or jsonb_array_length(p_rows) > 500 then
    return jsonb_build_object(
      'ok', false,
      'code', 'VALIDATION_ERROR',
      'message', 'Batch must be a non-empty array of at most 500 rows.'
    );
  end if;

  if not exists (select 1 from public.events where id = p_event_id) then
    return jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', 'Event not found.');
  end if;

  select * into v_branch from public.branches where id = p_branch_id;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', 'Branch not found.');
  end if;

  -- Register or lock open import session
  if v_import_id is not null then
    insert into public.import_sessions (
      import_id, event_id, branch_id, expected_rows, batches_received, rows_tagged, status
    )
    values (
      v_import_id, p_event_id, p_branch_id, v_expected_rows, 0, 0, 'open'
    )
    on conflict (import_id) do nothing;

    select * into v_session
    from public.import_sessions
    where import_id = v_import_id
    for update;

    if v_session.status <> 'open' then
      return jsonb_build_object(
        'ok', false,
        'code', 'VALIDATION_ERROR',
        'message', 'Import session is already finalized.'
      );
    end if;

    if v_session.event_id <> p_event_id
       or v_session.branch_id <> p_branch_id
       or v_session.expected_rows <> v_expected_rows
    then
      return jsonb_build_object(
        'ok', false,
        'code', 'VALIDATION_ERROR',
        'message', 'Import session parameters do not match existing open session.'
      );
    end if;
  end if;

  for v_item in select * from jsonb_array_elements(p_rows)
  loop
    v_raw_roll := trim(coalesce(v_item->>'roll_no', ''));
    v_name     := nullif(trim(coalesce(v_item->>'name', '')), '');
    v_year     := nullif(trim(coalesce(v_item->>'year', '')), '');
    v_section  := nullif(trim(coalesce(v_item->>'section', '')), '');
    v_extra    := case
                    when jsonb_typeof(v_item->'extra') = 'object' then v_item->'extra'
                    else '{}'::jsonb
                  end;

    -- Exact Excel scientific notation only (e.g. 1.23E+11); allows valid rolls like 21E045
    if v_raw_roll ~* '^[+-]?\d+(\.\d+)?e\+\d+$' then
      v_invalid := v_invalid || jsonb_build_array(
        jsonb_build_object('roll_no', v_raw_roll, 'reason', 'Scientific notation detected (format roll column as Text)')
      );
      continue;
    end if;

    v_roll := public.normalize_roll(v_raw_roll);

    if v_roll !~ '^[A-Z0-9]{3,12}$' then
      v_invalid := v_invalid || jsonb_build_array(
        jsonb_build_object('roll_no', v_raw_roll, 'reason', 'Roll number must be 3-12 letters or digits')
      );
      continue;
    end if;

    if v_name is null or char_length(v_name) > 120 then
      v_invalid := v_invalid || jsonb_build_array(
        jsonb_build_object('roll_no', v_roll, 'reason', 'Student name is required (max 120 chars)')
      );
      continue;
    end if;

    if v_year is not null and char_length(v_year) > 20 then
      v_year := left(v_year, 20);
    end if;
    if v_section is not null and char_length(v_section) > 20 then
      v_section := left(v_section, 20);
    end if;

    select * into v_existing
    from public.roll_master
    where event_id = p_event_id and roll_no = v_roll
    for update;

    if not found then
      insert into public.roll_master (
        event_id, roll_no, name, branch_id, year, section, extra, import_id
      )
      values (
        p_event_id, v_roll, v_name, p_branch_id, v_year, v_section, v_extra, v_import_id
      );
      v_added := v_added + 1;
    elsif v_existing.branch_id is not null and v_existing.branch_id <> p_branch_id then
      if coalesce(p_force_move, false) then
        update public.roll_master
        set branch_id = p_branch_id,
            name      = v_name,
            year      = v_year,
            section   = v_section,
            extra     = v_extra,
            import_id = coalesce(v_import_id, import_id)
        where event_id = p_event_id and roll_no = v_roll;

        update public.registrations
        set branch_id = p_branch_id,
            branch    = v_branch.name
        where event_id = p_event_id and roll_no = v_roll;

        v_updated := v_updated + 1;
      else
        select name into v_other_name from public.branches where id = v_existing.branch_id;
        v_conflicts := v_conflicts || jsonb_build_array(
          jsonb_build_object(
            'roll_no',              v_roll,
            'existing_branch_id',   v_existing.branch_id,
            'existing_branch_name', coalesce(v_other_name, 'Other branch')
          )
        );
      end if;
    else
      if v_existing.branch_id is not distinct from p_branch_id
         and v_existing.name is not distinct from v_name
         and v_existing.year is not distinct from v_year
         and v_existing.section is not distinct from v_section
         and v_existing.extra = v_extra
      then
        if v_import_id is not null and v_existing.import_id is distinct from v_import_id then
          update public.roll_master
          set import_id = v_import_id
          where event_id = p_event_id and roll_no = v_roll;
        end if;
        v_unchanged := v_unchanged + 1;
      else
        update public.roll_master
        set branch_id = p_branch_id,
            name      = v_name,
            year      = v_year,
            section   = v_section,
            extra     = v_extra,
            import_id = coalesce(v_import_id, import_id)
        where event_id = p_event_id and roll_no = v_roll;
        v_updated := v_updated + 1;
      end if;
    end if;
  end loop;

  if v_import_id is not null then
    select count(*)::int into v_tagged_total
    from public.roll_master
    where event_id = p_event_id
      and branch_id = p_branch_id
      and import_id = v_import_id;

    update public.import_sessions
    set batches_received = batches_received + 1,
        rows_tagged      = v_tagged_total
    where import_id = v_import_id;
  end if;

  insert into public.audit_log (admin_id, admin_name, action, detail)
  values (
    p_admin_id,
    p_admin_name,
    'IMPORT_BRANCH_ROLLS',
    jsonb_build_object(
      'event_id',        p_event_id,
      'branch_id',       p_branch_id,
      'branch_name',     v_branch.name,
      'mode',            p_mode,
      'import_id',       v_import_id,
      'expected_rows',   v_expected_rows,
      'rows_tagged',     v_tagged_total,
      'force_move',      coalesce(p_force_move, false),
      'added',           v_added,
      'updated',         v_updated,
      'unchanged',       v_unchanged,
      'removed',         0,
      'kept_registered', 0,
      'conflicts',       jsonb_array_length(v_conflicts),
      'invalid',         jsonb_array_length(v_invalid)
    )
  );

  return jsonb_build_object(
    'ok',                     true,
    'added',                  v_added,
    'updated',                v_updated,
    'unchanged',              v_unchanged,
    'removed',                0,
    'kept_registered',        0,
    'affected_registrations', 0,
    'rows_tagged',            v_tagged_total,
    'conflicts',              v_conflicts,
    'invalid',                v_invalid
  );
end;
$$;

create or replace function public.finalize_branch_import(
  p_event_id   bigint,
  p_branch_id  bigint,
  p_import_id  text,
  p_admin_id   text,
  p_admin_name text
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_branch          public.branches%rowtype;
  v_session         public.import_sessions%rowtype;
  v_clean_id        text;
  v_actual_tagged   int := 0;
  v_removed         int := 0;
  v_kept_registered int := 0;
begin
  v_clean_id := nullif(trim(coalesce(p_import_id, '')), '');
  if v_clean_id is null then
    return jsonb_build_object(
      'ok', false,
      'code', 'VALIDATION_ERROR',
      'message', 'import_id is required.'
    );
  end if;

  select * into v_branch from public.branches where id = p_branch_id;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', 'Branch not found.');
  end if;

  select * into v_session
  from public.import_sessions
  where import_id = v_clean_id
  for update;

  if not found or v_session.event_id <> p_event_id or v_session.branch_id <> p_branch_id then
    return jsonb_build_object(
      'ok', false,
      'code', 'VALIDATION_ERROR',
      'reason', 'IMPORT_SESSION_NOT_FOUND',
      'message', 'Import session not found for this event and branch.'
    );
  end if;

  -- Idempotent second finalize call: do nothing (zero deletes, zero duplicate audit rows)
  if v_session.status = 'finalized' then
    return jsonb_build_object(
      'ok',                     true,
      'already_finalized',      true,
      'removed',                0,
      'kept_registered',        0,
      'affected_registrations', 0
    );
  end if;

  select count(*)::int into v_actual_tagged
  from public.roll_master
  where event_id = p_event_id
    and branch_id = p_branch_id
    and import_id = v_clean_id;

  if v_session.expected_rows <= 0 or v_actual_tagged <> v_session.expected_rows then
    return jsonb_build_object(
      'ok',            false,
      'code',          'VALIDATION_ERROR',
      'reason',        'IMPORT_SESSION_INCOMPLETE',
      'expected_rows', v_session.expected_rows,
      'rows_tagged',   v_actual_tagged,
      'message',       format(
        'Cannot finalize incomplete import session: %s of %s expected rows tagged.',
        v_actual_tagged,
        v_session.expected_rows
      )
    );
  end if;

  update public.import_sessions
  set status       = 'finalized',
      rows_tagged  = v_actual_tagged,
      finalized_at = now()
  where import_id = v_clean_id;

  select count(*)::int into v_kept_registered
  from public.roll_master rm
  where rm.event_id = p_event_id
    and rm.branch_id = p_branch_id
    and rm.import_id is distinct from v_clean_id
    and exists (
      select 1 from public.registrations r
      where r.event_id = rm.event_id and r.roll_no = rm.roll_no
    );

  delete from public.roll_master rm
  where rm.event_id = p_event_id
    and rm.branch_id = p_branch_id
    and rm.import_id is distinct from v_clean_id
    and not exists (
      select 1 from public.registrations r
      where r.event_id = rm.event_id and r.roll_no = rm.roll_no
    );

  get diagnostics v_removed = row_count;

  insert into public.audit_log (admin_id, admin_name, action, detail)
  values (
    p_admin_id,
    p_admin_name,
    'FINALIZE_BRANCH_REPLACE',
    jsonb_build_object(
      'event_id',         p_event_id,
      'branch_id',        p_branch_id,
      'branch_name',      v_branch.name,
      'import_id',        v_clean_id,
      'expected_rows',    v_session.expected_rows,
      'batches_received', v_session.batches_received,
      'rows_tagged',      v_actual_tagged,
      'removed',          v_removed,
      'kept_registered',  v_kept_registered
    )
  );

  return jsonb_build_object(
    'ok',                     true,
    'already_finalized',      false,
    'removed',                v_removed,
    'kept_registered',        v_kept_registered,
    'affected_registrations', v_kept_registered
  );
end;
$$;

create or replace function public.clear_branch_rolls(
  p_event_id   bigint,
  p_branch_id  bigint,
  p_admin_id   text,
  p_admin_name text
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_branch          public.branches%rowtype;
  v_deleted         int := 0;
  v_kept_registered int := 0;
begin
  select * into v_branch from public.branches where id = p_branch_id;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', 'Branch not found.');
  end if;

  select count(*)::int into v_kept_registered
  from public.roll_master rm
  where rm.event_id = p_event_id
    and rm.branch_id = p_branch_id
    and exists (
      select 1 from public.registrations r
      where r.event_id = rm.event_id and r.roll_no = rm.roll_no
    );

  delete from public.roll_master rm
  where rm.event_id = p_event_id
    and rm.branch_id = p_branch_id
    and not exists (
      select 1 from public.registrations r
      where r.event_id = rm.event_id and r.roll_no = rm.roll_no
    );

  get diagnostics v_deleted = row_count;

  insert into public.audit_log (admin_id, admin_name, action, detail)
  values (
    p_admin_id,
    p_admin_name,
    'CLEAR_BRANCH_ROLLS',
    jsonb_build_object(
      'event_id',                p_event_id,
      'branch_id',               p_branch_id,
      'branch_name',             v_branch.name,
      'deleted',                 v_deleted,
      'kept_registered',         v_kept_registered,
      'preserved_registrations', v_kept_registered
    )
  );

  return jsonb_build_object(
    'ok',                      true,
    'deleted',                 v_deleted,
    'kept_registered',         v_kept_registered,
    'preserved_registrations', v_kept_registered
  );
end;
$$;

-- Re-assert locked publish_site_content so older 008 deployments also acquire the row lock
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

-- -----------------------------------------
-- 4. SCHEMA SAFETY NET RPC (`schema_status`)
--    - Checks EVERY privilege one privilege at a time (never comma lists!).
--    - Verifies every table, column, storage bucket, and function signature across 001-009.
--    - Reports per-migration `missing` details AND top-level `missing` migration IDs.
-- -----------------------------------------
create or replace function public.schema_status()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, extensions
as $$
declare
  v_m001_missing text[] := array[]::text[];
  v_m002_missing text[] := array[]::text[];
  v_m003_missing text[] := array[]::text[];
  v_m004_missing text[] := array[]::text[];
  v_m005_missing text[] := array[]::text[];
  v_m006_missing text[] := array[]::text[];
  v_m007_missing text[] := array[]::text[];
  v_m008_missing text[] := array[]::text[];
  v_m009_missing text[] := array[]::text[];
  v_migrations   jsonb;
  v_missing      jsonb;
begin
  -- 001: 10 baseline tables + 8 baseline RPC signatures
  if to_regclass('public.events') is null then v_m001_missing := array_append(v_m001_missing, 'table:public.events'); end if;
  if to_regclass('public.branches') is null then v_m001_missing := array_append(v_m001_missing, 'table:public.branches'); end if;
  if to_regclass('public.roll_master') is null then v_m001_missing := array_append(v_m001_missing, 'table:public.roll_master'); end if;
  if to_regclass('public.registrations') is null then v_m001_missing := array_append(v_m001_missing, 'table:public.registrations'); end if;
  if to_regclass('public.admins') is null then v_m001_missing := array_append(v_m001_missing, 'table:public.admins'); end if;
  if to_regclass('public.settings') is null then v_m001_missing := array_append(v_m001_missing, 'table:public.settings'); end if;
  if to_regclass('public.admin_logins') is null then v_m001_missing := array_append(v_m001_missing, 'table:public.admin_logins'); end if;
  if to_regclass('public.gallery_items') is null then v_m001_missing := array_append(v_m001_missing, 'table:public.gallery_items'); end if;
  if to_regclass('public.audit_log') is null then v_m001_missing := array_append(v_m001_missing, 'table:public.audit_log'); end if;
  if to_regclass('public.recover_attempts') is null then v_m001_missing := array_append(v_m001_missing, 'table:public.recover_attempts'); end if;
  if to_regprocedure('public.normalize_roll(text)') is null then v_m001_missing := array_append(v_m001_missing, 'fn:public.normalize_roll(text)'); end if;
  if to_regprocedure('public.register_student(bigint,text,text,text)') is null then v_m001_missing := array_append(v_m001_missing, 'fn:public.register_student(bigint,text,text,text)'); end if;
  if to_regprocedure('public.recover_pass(text,text,bigint)') is null then v_m001_missing := array_append(v_m001_missing, 'fn:public.recover_pass(text,text,bigint)'); end if;
  if to_regprocedure('public.approve_waiting(uuid,text,text)') is null then v_m001_missing := array_append(v_m001_missing, 'fn:public.approve_waiting(uuid,text,text)'); end if;
  if to_regprocedure('public.mark_attended(text,text,text)') is null then v_m001_missing := array_append(v_m001_missing, 'fn:public.mark_attended(text,text,text)'); end if;
  if to_regprocedure('public.lookup_pass(text)') is null then v_m001_missing := array_append(v_m001_missing, 'fn:public.lookup_pass(text)'); end if;
  if to_regprocedure('public.set_pass_limit(bigint,integer,text,text)') is null then v_m001_missing := array_append(v_m001_missing, 'fn:public.set_pass_limit(bigint,integer,text,text)'); end if;
  if to_regprocedure('public.reset_pass(text,bigint,text,text)') is null then v_m001_missing := array_append(v_m001_missing, 'fn:public.reset_pass(text,bigint,text,text)'); end if;

  -- 002: gallery bucket + baseline function execute lockdown
  if not exists (select 1 from storage.buckets where id = 'gallery' and public = true and file_size_limit = 262144) then
    v_m002_missing := array_append(v_m002_missing, 'bucket:gallery(262144)');
  end if;
  if to_regprocedure('public.register_student(bigint,text,text,text)') is null then
    v_m002_missing := array_append(v_m002_missing, 'fn:public.register_student');
  else
    if has_function_privilege('anon', 'public.register_student(bigint,text,text,text)', 'EXECUTE') then
      v_m002_missing := array_append(v_m002_missing, 'revoke_anon:register_student');
    end if;
    if has_function_privilege('authenticated', 'public.register_student(bigint,text,text,text)', 'EXECUTE') then
      v_m002_missing := array_append(v_m002_missing, 'revoke_authenticated:register_student');
    end if;
    if not has_function_privilege('service_role', 'public.register_student(bigint,text,text,text)', 'EXECUTE') then
      v_m002_missing := array_append(v_m002_missing, 'grant_service_role:register_student');
    end if;
  end if;

  -- 003: login_attempts, branches.active, start_new_event & login rate-limit RPCs
  if to_regclass('public.login_attempts') is null then v_m003_missing := array_append(v_m003_missing, 'table:public.login_attempts'); end if;
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'branches' and column_name = 'active'
  ) then
    v_m003_missing := array_append(v_m003_missing, 'column:public.branches.active');
  end if;
  if to_regprocedure('public.start_new_event(text,date,text,integer,text,text)') is null then
    v_m003_missing := array_append(v_m003_missing, 'fn:public.start_new_event(text,date,text,integer,text,text)');
  end if;
  if to_regprocedure('public.login_is_locked(text,text)') is null then
    v_m003_missing := array_append(v_m003_missing, 'fn:public.login_is_locked(text,text)');
  end if;
  if to_regprocedure('public.login_record_failure(text,text)') is null then
    v_m003_missing := array_append(v_m003_missing, 'fn:public.login_record_failure(text,text)');
  end if;
  if to_regprocedure('public.login_clear(text,text)') is null then
    v_m003_missing := array_append(v_m003_missing, 'fn:public.login_clear(text,text)');
  end if;

  -- 004: table grants checked one privilege at a time (NEVER comma lists)
  if to_regclass('public.settings') is null then
    v_m004_missing := array_append(v_m004_missing, 'table:public.settings');
  else
    if not has_table_privilege('service_role', 'public.settings', 'SELECT') then v_m004_missing := array_append(v_m004_missing, 'grant:service_role:settings:SELECT'); end if;
    if not has_table_privilege('service_role', 'public.settings', 'INSERT') then v_m004_missing := array_append(v_m004_missing, 'grant:service_role:settings:INSERT'); end if;
    if not has_table_privilege('service_role', 'public.settings', 'UPDATE') then v_m004_missing := array_append(v_m004_missing, 'grant:service_role:settings:UPDATE'); end if;
    if not has_table_privilege('service_role', 'public.settings', 'DELETE') then v_m004_missing := array_append(v_m004_missing, 'grant:service_role:settings:DELETE'); end if;

    if has_table_privilege('anon', 'public.settings', 'SELECT') then v_m004_missing := array_append(v_m004_missing, 'revoke:anon:settings:SELECT'); end if;
    if has_table_privilege('anon', 'public.settings', 'INSERT') then v_m004_missing := array_append(v_m004_missing, 'revoke:anon:settings:INSERT'); end if;
    if has_table_privilege('anon', 'public.settings', 'UPDATE') then v_m004_missing := array_append(v_m004_missing, 'revoke:anon:settings:UPDATE'); end if;
    if has_table_privilege('anon', 'public.settings', 'DELETE') then v_m004_missing := array_append(v_m004_missing, 'revoke:anon:settings:DELETE'); end if;
    if has_table_privilege('anon', 'public.settings', 'TRUNCATE') then v_m004_missing := array_append(v_m004_missing, 'revoke:anon:settings:TRUNCATE'); end if;
    if has_table_privilege('anon', 'public.settings', 'REFERENCES') then v_m004_missing := array_append(v_m004_missing, 'revoke:anon:settings:REFERENCES'); end if;
    if has_table_privilege('anon', 'public.settings', 'TRIGGER') then v_m004_missing := array_append(v_m004_missing, 'revoke:anon:settings:TRIGGER'); end if;

    if has_table_privilege('authenticated', 'public.settings', 'SELECT') then v_m004_missing := array_append(v_m004_missing, 'revoke:authenticated:settings:SELECT'); end if;
    if has_table_privilege('authenticated', 'public.settings', 'INSERT') then v_m004_missing := array_append(v_m004_missing, 'revoke:authenticated:settings:INSERT'); end if;
    if has_table_privilege('authenticated', 'public.settings', 'UPDATE') then v_m004_missing := array_append(v_m004_missing, 'revoke:authenticated:settings:UPDATE'); end if;
    if has_table_privilege('authenticated', 'public.settings', 'DELETE') then v_m004_missing := array_append(v_m004_missing, 'revoke:authenticated:settings:DELETE'); end if;
    if has_table_privilege('authenticated', 'public.settings', 'TRUNCATE') then v_m004_missing := array_append(v_m004_missing, 'revoke:authenticated:settings:TRUNCATE'); end if;
    if has_table_privilege('authenticated', 'public.settings', 'REFERENCES') then v_m004_missing := array_append(v_m004_missing, 'revoke:authenticated:settings:REFERENCES'); end if;
    if has_table_privilege('authenticated', 'public.settings', 'TRIGGER') then v_m004_missing := array_append(v_m004_missing, 'revoke:authenticated:settings:TRIGGER'); end if;
  end if;

  -- 005: branch_id/year/section/extra columns + branch import/clear/stats RPCs
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'roll_master' and column_name = 'branch_id'
  ) then
    v_m005_missing := array_append(v_m005_missing, 'column:public.roll_master.branch_id');
  end if;
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'roll_master' and column_name = 'extra'
  ) then
    v_m005_missing := array_append(v_m005_missing, 'column:public.roll_master.extra');
  end if;
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'registrations' and column_name = 'branch_id'
  ) then
    v_m005_missing := array_append(v_m005_missing, 'column:public.registrations.branch_id');
  end if;
  if to_regprocedure('public.import_branch_rolls(bigint,bigint,text,jsonb,boolean,text,text)') is null then
    v_m005_missing := array_append(v_m005_missing, 'fn:public.import_branch_rolls(bigint,bigint,text,jsonb,boolean,text,text)');
  end if;
  if to_regprocedure('public.clear_branch_rolls(bigint,bigint,text,text)') is null then
    v_m005_missing := array_append(v_m005_missing, 'fn:public.clear_branch_rolls(bigint,bigint,text,text)');
  end if;
  if to_regprocedure('public.get_branch_stats(bigint)') is null then
    v_m005_missing := array_append(v_m005_missing, 'fn:public.get_branch_stats(bigint)');
  end if;

  -- 006: photo_frames table + single-privilege checks + frames bucket
  if to_regclass('public.photo_frames') is null then
    v_m006_missing := array_append(v_m006_missing, 'table:public.photo_frames');
  else
    if not has_table_privilege('service_role', 'public.photo_frames', 'SELECT') then v_m006_missing := array_append(v_m006_missing, 'grant:service_role:photo_frames:SELECT'); end if;
    if not has_table_privilege('service_role', 'public.photo_frames', 'INSERT') then v_m006_missing := array_append(v_m006_missing, 'grant:service_role:photo_frames:INSERT'); end if;
    if not has_table_privilege('service_role', 'public.photo_frames', 'UPDATE') then v_m006_missing := array_append(v_m006_missing, 'grant:service_role:photo_frames:UPDATE'); end if;
    if not has_table_privilege('service_role', 'public.photo_frames', 'DELETE') then v_m006_missing := array_append(v_m006_missing, 'grant:service_role:photo_frames:DELETE'); end if;
    if has_table_privilege('anon', 'public.photo_frames', 'SELECT') then v_m006_missing := array_append(v_m006_missing, 'revoke:anon:photo_frames:SELECT'); end if;
    if has_table_privilege('anon', 'public.photo_frames', 'TRUNCATE') then v_m006_missing := array_append(v_m006_missing, 'revoke:anon:photo_frames:TRUNCATE'); end if;
  end if;
  if not exists (select 1 from storage.buckets where id = 'frames' and public = true and file_size_limit = 524288) then
    v_m006_missing := array_append(v_m006_missing, 'bucket:frames(524288)');
  end if;

  -- 007: Drive URL columns + gallery flags
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'events' and column_name = 'upload_drive_url'
  ) then
    v_m007_missing := array_append(v_m007_missing, 'column:public.events.upload_drive_url');
  end if;
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'events' and column_name = 'main_drive_url'
  ) then
    v_m007_missing := array_append(v_m007_missing, 'column:public.events.main_drive_url');
  end if;
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'gallery_items' and column_name = 'show_on_homepage'
  ) then
    v_m007_missing := array_append(v_m007_missing, 'column:public.gallery_items.show_on_homepage');
  end if;
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'gallery_items' and column_name = 'deprecated'
  ) then
    v_m007_missing := array_append(v_m007_missing, 'column:public.gallery_items.deprecated');
  end if;

  -- 008: site_content + site_content_revisions + publish_site_content + single-privilege checks
  if to_regclass('public.site_content') is null then
    v_m008_missing := array_append(v_m008_missing, 'table:public.site_content');
  else
    if not has_table_privilege('service_role', 'public.site_content', 'SELECT') then v_m008_missing := array_append(v_m008_missing, 'grant:service_role:site_content:SELECT'); end if;
    if not has_table_privilege('service_role', 'public.site_content', 'INSERT') then v_m008_missing := array_append(v_m008_missing, 'grant:service_role:site_content:INSERT'); end if;
    if not has_table_privilege('service_role', 'public.site_content', 'UPDATE') then v_m008_missing := array_append(v_m008_missing, 'grant:service_role:site_content:UPDATE'); end if;
    if not has_table_privilege('service_role', 'public.site_content', 'DELETE') then v_m008_missing := array_append(v_m008_missing, 'grant:service_role:site_content:DELETE'); end if;
    if has_table_privilege('anon', 'public.site_content', 'SELECT') then v_m008_missing := array_append(v_m008_missing, 'revoke:anon:site_content:SELECT'); end if;
  end if;
  if to_regclass('public.site_content_revisions') is null then
    v_m008_missing := array_append(v_m008_missing, 'table:public.site_content_revisions');
  else
    if not has_table_privilege('service_role', 'public.site_content_revisions', 'SELECT') then v_m008_missing := array_append(v_m008_missing, 'grant:service_role:site_content_revisions:SELECT'); end if;
    if not has_table_privilege('service_role', 'public.site_content_revisions', 'INSERT') then v_m008_missing := array_append(v_m008_missing, 'grant:service_role:site_content_revisions:INSERT'); end if;
    if not has_table_privilege('service_role', 'public.site_content_revisions', 'UPDATE') then v_m008_missing := array_append(v_m008_missing, 'grant:service_role:site_content_revisions:UPDATE'); end if;
    if not has_table_privilege('service_role', 'public.site_content_revisions', 'DELETE') then v_m008_missing := array_append(v_m008_missing, 'grant:service_role:site_content_revisions:DELETE'); end if;
  end if;
  if to_regprocedure('public.publish_site_content(bigint,jsonb,text,text,text)') is null then
    v_m008_missing := array_append(v_m008_missing, 'fn:public.publish_site_content(bigint,jsonb,text,text,text)');
  end if;

  -- 009: import_sessions table + grants, roll_master.import_id, preview/finalize/dashboard/schema_status/prod_readiness_audit
  if to_regclass('public.import_sessions') is null then
    v_m009_missing := array_append(v_m009_missing, 'table:public.import_sessions');
  else
    if not has_table_privilege('service_role', 'public.import_sessions', 'SELECT') then v_m009_missing := array_append(v_m009_missing, 'grant:service_role:import_sessions:SELECT'); end if;
    if not has_table_privilege('service_role', 'public.import_sessions', 'INSERT') then v_m009_missing := array_append(v_m009_missing, 'grant:service_role:import_sessions:INSERT'); end if;
    if not has_table_privilege('service_role', 'public.import_sessions', 'UPDATE') then v_m009_missing := array_append(v_m009_missing, 'grant:service_role:import_sessions:UPDATE'); end if;
    if not has_table_privilege('service_role', 'public.import_sessions', 'DELETE') then v_m009_missing := array_append(v_m009_missing, 'grant:service_role:import_sessions:DELETE'); end if;
    if has_table_privilege('anon', 'public.import_sessions', 'SELECT') then v_m009_missing := array_append(v_m009_missing, 'revoke:anon:import_sessions:SELECT'); end if;
    if has_table_privilege('anon', 'public.import_sessions', 'INSERT') then v_m009_missing := array_append(v_m009_missing, 'revoke:anon:import_sessions:INSERT'); end if;
    if has_table_privilege('anon', 'public.import_sessions', 'UPDATE') then v_m009_missing := array_append(v_m009_missing, 'revoke:anon:import_sessions:UPDATE'); end if;
    if has_table_privilege('anon', 'public.import_sessions', 'DELETE') then v_m009_missing := array_append(v_m009_missing, 'revoke:anon:import_sessions:DELETE'); end if;
    if has_table_privilege('anon', 'public.import_sessions', 'TRUNCATE') then v_m009_missing := array_append(v_m009_missing, 'revoke:anon:import_sessions:TRUNCATE'); end if;
    if has_table_privilege('anon', 'public.import_sessions', 'REFERENCES') then v_m009_missing := array_append(v_m009_missing, 'revoke:anon:import_sessions:REFERENCES'); end if;
    if has_table_privilege('anon', 'public.import_sessions', 'TRIGGER') then v_m009_missing := array_append(v_m009_missing, 'revoke:anon:import_sessions:TRIGGER'); end if;
  end if;
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'roll_master' and column_name = 'import_id'
  ) then
    v_m009_missing := array_append(v_m009_missing, 'column:public.roll_master.import_id');
  end if;
  if to_regprocedure('public.preview_branch_conflicts(bigint,bigint,text[])') is null then
    v_m009_missing := array_append(v_m009_missing, 'fn:public.preview_branch_conflicts(bigint,bigint,text[])');
  end if;
  if to_regprocedure('public.finalize_branch_import(bigint,bigint,text,text,text)') is null then
    v_m009_missing := array_append(v_m009_missing, 'fn:public.finalize_branch_import(bigint,bigint,text,text,text)');
  end if;
  if to_regprocedure('public.get_admin_dashboard()') is null then
    v_m009_missing := array_append(v_m009_missing, 'fn:public.get_admin_dashboard()');
  end if;
  if to_regprocedure('public.schema_status()') is null then
    v_m009_missing := array_append(v_m009_missing, 'fn:public.schema_status()');
  end if;
  if to_regprocedure('public.prod_readiness_audit()') is null then
    v_m009_missing := array_append(v_m009_missing, 'fn:public.prod_readiness_audit()');
  end if;

  v_migrations := jsonb_build_array(
    jsonb_build_object('id', '001', 'file', '001_init.sql',                              'ok', cardinality(v_m001_missing) = 0, 'missing', to_jsonb(v_m001_missing)),
    jsonb_build_object('id', '002', 'file', '002_security_and_storage.sql',              'ok', cardinality(v_m002_missing) = 0, 'missing', to_jsonb(v_m002_missing)),
    jsonb_build_object('id', '003', 'file', '003_hardening_and_features.sql',            'ok', cardinality(v_m003_missing) = 0, 'missing', to_jsonb(v_m003_missing)),
    jsonb_build_object('id', '004', 'file', '004_table_grants.sql',                      'ok', cardinality(v_m004_missing) = 0, 'missing', to_jsonb(v_m004_missing)),
    jsonb_build_object('id', '005', 'file', '005_branch_student_data.sql',               'ok', cardinality(v_m005_missing) = 0, 'missing', to_jsonb(v_m005_missing)),
    jsonb_build_object('id', '006', 'file', '006_photo_frames.sql',                      'ok', cardinality(v_m006_missing) = 0, 'missing', to_jsonb(v_m006_missing)),
    jsonb_build_object('id', '007', 'file', '007_event_photo_drive.sql',                 'ok', cardinality(v_m007_missing) = 0, 'missing', to_jsonb(v_m007_missing)),
    jsonb_build_object('id', '008', 'file', '008_site_content.sql',                      'ok', cardinality(v_m008_missing) = 0, 'missing', to_jsonb(v_m008_missing)),
    jsonb_build_object('id', '009', 'file', '009_schema_status_and_import_sessions.sql', 'ok', cardinality(v_m009_missing) = 0, 'missing', to_jsonb(v_m009_missing))
  );

  select coalesce(jsonb_agg(m->>'id'), '[]'::jsonb)
  into v_missing
  from jsonb_array_elements(v_migrations) as m
  where (m->>'ok')::boolean = false;

  return jsonb_build_object(
    'ok',         true,
    'schema_ok',  jsonb_array_length(v_missing) = 0,
    'missing',    v_missing,
    'migrations', v_migrations
  );
end;
$$;

-- -----------------------------------------
-- 5. STRICTLY READ-ONLY PRODUCTION READINESS AUDIT RPC (`prod_readiness_audit`)
--    Used by `npm run prod:check` over supabase-js (SELECT only, never writes).
-- -----------------------------------------
create or replace function public.prod_readiness_audit()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, extensions
as $$
declare
  v_rls_tables     jsonb;
  v_storage_writes jsonb;
  v_fn_grants      jsonb;
  v_tbl_grants     jsonb;
  v_buckets        jsonb;
  v_schema         jsonb;
begin
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'table_name',   row_data.table_name,
        'rls_enabled',  row_data.rls_enabled,
        'policy_count', row_data.policy_count
      )
      order by row_data.table_name
    ),
    '[]'::jsonb
  )
  into v_rls_tables
  from (
    select
      t.tablename as table_name,
      t.rowsecurity as rls_enabled,
      count(pol.policyname)::int as policy_count
    from pg_tables t
    left join pg_policies pol
      on pol.schemaname = t.schemaname
     and pol.tablename  = t.tablename
    where t.schemaname = 'public'
    group by t.tablename, t.rowsecurity
  ) row_data;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'policyname', pol.policyname,
        'cmd',        pol.cmd,
        'roles',      pol.roles
      )
      order by pol.policyname
    ),
    '[]'::jsonb
  )
  into v_storage_writes
  from pg_policies pol
  where pol.schemaname = 'storage'
    and pol.tablename  = 'objects'
    and pol.cmd in ('INSERT', 'UPDATE', 'DELETE', 'ALL');

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'signature',                 p.oid::regprocedure::text,
        'security_definer',          p.prosecdef,
        'has_search_path',           exists (
                                       select 1
                                       from unnest(coalesce(p.proconfig, array[]::text[])) cfg
                                       where cfg like 'search_path=%'
                                     ),
        'anon_can_execute',          has_function_privilege('anon', p.oid, 'EXECUTE'),
        'authenticated_can_execute', has_function_privilege('authenticated', p.oid, 'EXECUTE'),
        'service_role_can_execute',  has_function_privilege('service_role', p.oid, 'EXECUTE')
      )
      order by p.oid::regprocedure::text
    ),
    '[]'::jsonb
  )
  into v_fn_grants
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public'
    and p.prokind = 'f'
    and p.proname <> 'rls_auto_enable';

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'table_name', c.relname,
        'service_role_has_crud', (
          has_table_privilege('service_role', c.oid, 'SELECT') and
          has_table_privilege('service_role', c.oid, 'INSERT') and
          has_table_privilege('service_role', c.oid, 'UPDATE') and
          has_table_privilege('service_role', c.oid, 'DELETE')
        ),
        'anon_has_any', (
          has_table_privilege('anon', c.oid, 'SELECT') or
          has_table_privilege('anon', c.oid, 'INSERT') or
          has_table_privilege('anon', c.oid, 'UPDATE') or
          has_table_privilege('anon', c.oid, 'DELETE') or
          has_table_privilege('anon', c.oid, 'TRUNCATE') or
          has_table_privilege('anon', c.oid, 'REFERENCES') or
          has_table_privilege('anon', c.oid, 'TRIGGER')
        ),
        'authenticated_has_any', (
          has_table_privilege('authenticated', c.oid, 'SELECT') or
          has_table_privilege('authenticated', c.oid, 'INSERT') or
          has_table_privilege('authenticated', c.oid, 'UPDATE') or
          has_table_privilege('authenticated', c.oid, 'DELETE') or
          has_table_privilege('authenticated', c.oid, 'TRUNCATE') or
          has_table_privilege('authenticated', c.oid, 'REFERENCES') or
          has_table_privilege('authenticated', c.oid, 'TRIGGER')
        )
      )
      order by c.relname
    ),
    '[]'::jsonb
  )
  into v_tbl_grants
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public'
    and c.relkind = 'r';

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id',                 b.id,
        'public',             b.public,
        'file_size_limit',    b.file_size_limit,
        'allowed_mime_types', b.allowed_mime_types
      )
      order by b.id
    ),
    '[]'::jsonb
  )
  into v_buckets
  from storage.buckets b
  where b.id in ('gallery', 'frames');

  v_schema := public.schema_status();

  return jsonb_build_object(
    'ok',                     true,
    'schema',                 v_schema,
    'rls_tables',             v_rls_tables,
    'storage_write_policies', v_storage_writes,
    'function_grants',        v_fn_grants,
    'table_grants',           v_tbl_grants,
    'buckets',                v_buckets
  );
end;
$$;

-- -----------------------------------------
-- 6. SINGLE-ROUND-TRIP ADMIN DASHBOARD RPC (`get_admin_dashboard`)
-- -----------------------------------------
create or replace function public.get_admin_dashboard()
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_event             public.events%rowtype;
  v_registered        int := 0;
  v_confirmed         int := 0;
  v_waiting           int := 0;
  v_attended          int := 0;
  v_total_rolls       int := 0;
  v_unassigned_rolls  int := 0;
  v_active_branches   jsonb := '[]'::jsonb;
  v_homepage_pub      boolean := false;
  v_active_frames     int := 0;
  v_schema            jsonb;
begin
  select * into v_event
  from public.events
  where is_active = true
  limit 1;

  if not found then
    return jsonb_build_object(
      'ok',      false,
      'code',    'NO_ACTIVE_EVENT',
      'message', 'No active event found.'
    );
  end if;

  select
    count(*)::int,
    count(*) filter (where status = 'confirmed')::int,
    count(*) filter (where status = 'waiting')::int,
    count(*) filter (where attended_at is not null)::int
  into v_registered, v_confirmed, v_waiting, v_attended
  from public.registrations
  where event_id = v_event.id;

  with rm_by_branch as (
    select branch_id, count(*)::int as cnt
    from public.roll_master
    where event_id = v_event.id
    group by branch_id
  )
  select
    coalesce(
      jsonb_agg(
        jsonb_build_object(
          'id',         b.id,
          'name',       b.name,
          'roll_count', coalesce(rm.cnt, 0)
        )
        order by b.sort asc, b.id asc
      ),
      '[]'::jsonb
    )
  into v_active_branches
  from public.branches b
  left join rm_by_branch rm on rm.branch_id = b.id
  where b.active = true;

  select
    count(*)::int,
    count(*) filter (where rm.branch_id is null or not exists (
      select 1 from public.branches b where b.id = rm.branch_id and b.active = true
    ))::int
  into v_total_rolls, v_unassigned_rolls
  from public.roll_master rm
  where rm.event_id = v_event.id;

  select exists (
    select 1 from public.site_content where event_id = v_event.id
  ) into v_homepage_pub;

  select count(*)::int into v_active_frames
  from public.photo_frames
  where active = true;

  v_schema := public.schema_status();

  return jsonb_build_object(
    'ok', true,
    'event', jsonb_build_object(
      'id',                v_event.id,
      'name',              v_event.name,
      'event_date',        v_event.event_date,
      'venue',             v_event.venue,
      'pass_limit',        v_event.pass_limit,
      'registration_open', v_event.registration_open,
      'upload_drive_url',  v_event.upload_drive_url,
      'main_drive_url',    v_event.main_drive_url
    ),
    'counters', jsonb_build_object(
      'registered', v_registered,
      'confirmed',  v_confirmed,
      'waiting',    v_waiting,
      'attended',   v_attended,
      'limit',      v_event.pass_limit
    ),
    'signals', jsonb_build_object(
      'activeBranches',    v_active_branches,
      'totalRolls',        v_total_rolls,
      'unassignedRolls',   v_unassigned_rolls,
      'homepagePublished', v_homepage_pub,
      'activeFrames',      v_active_frames
    ),
    'schema', v_schema
  );
end;
$$;

-- -----------------------------------------
-- 7. FUNCTION PRIVILEGE LOCKDOWN
-- -----------------------------------------
revoke all on function public.preview_branch_conflicts(bigint, bigint, text[])                     from public, anon, authenticated;
revoke all on function public.import_branch_rolls(bigint, bigint, text, jsonb, boolean, text, text) from public, anon, authenticated;
revoke all on function public.finalize_branch_import(bigint, bigint, text, text, text)             from public, anon, authenticated;
revoke all on function public.clear_branch_rolls(bigint, bigint, text, text)                       from public, anon, authenticated;
revoke all on function public.publish_site_content(bigint, jsonb, text, text, text)                from public, anon, authenticated;
revoke all on function public.schema_status()                                                      from public, anon, authenticated;
revoke all on function public.prod_readiness_audit()                                               from public, anon, authenticated;
revoke all on function public.get_admin_dashboard()                                                from public, anon, authenticated;

grant execute on function public.preview_branch_conflicts(bigint, bigint, text[])                     to service_role;
grant execute on function public.import_branch_rolls(bigint, bigint, text, jsonb, boolean, text, text) to service_role;
grant execute on function public.finalize_branch_import(bigint, bigint, text, text, text)             to service_role;
grant execute on function public.clear_branch_rolls(bigint, bigint, text, text)                       to service_role;
grant execute on function public.publish_site_content(bigint, jsonb, text, text, text)                to service_role;
grant execute on function public.schema_status()                                                      to service_role;
grant execute on function public.prod_readiness_audit()                                               to service_role;
grant execute on function public.get_admin_dashboard()                                                to service_role;
