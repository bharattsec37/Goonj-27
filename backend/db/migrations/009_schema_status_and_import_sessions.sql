-- =============================================================
-- Goonj Pass — Migration 009: Schema Safety Net, Session-Finalized Branch Replace,
-- Exact Scientific-Notation Rule, Dashboard Single-RPC & Performance Indexes
-- Run in Supabase SQL Editor AFTER migrations 001 through 008.
-- Non-destructive & idempotent: safe to re-run; drops or deletes NO existing data.
-- =============================================================

-- ─────────────────────────────────────────
-- 1.  SCHEMA & PERFORMANCE INDEXES
-- ─────────────────────────────────────────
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

-- ─────────────────────────────────────────
-- 2.  CONFLICT PREVIEW RPC (Bug 4 — exact conflict & affected-registration count before import)
-- ─────────────────────────────────────────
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
  v_conflict_rolls int := 0;
  v_conflict_regs  int := 0;
  v_branch_regs    int := 0;
  v_branch_master  int := 0;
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
      count(r.id)::int
    into v_conflict_rolls, v_conflict_regs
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
    'branch_in_master',       v_branch_master,
    'branch_registered',      v_branch_regs
  );
end;
$$;

-- ─────────────────────────────────────────
-- 3.  UPDATED import_branch_rolls, finalize_branch_import & clear_branch_rolls (Bug 4)
--     - Scientific notation matches ONLY Excel's real format: ^[+-]?\d+(\.\d+)?e\+\d+$
--       (rejects 1.23E+11, accepts valid rolls like 21E045 and CS24E01).
--     - Supports session-based replace (`p_mode = 'replace_batch:<import_id>'`) where
--       batches only merge + stamp `import_id`, and `finalize_branch_import` cleans up
--       untagged rows once at the end (an abandoned session destroys nothing).
--     - NEVER deletes roll_master rows that have a matching registration (recover_pass
--       needs roll_master.name); returns `kept_registered`.
-- ─────────────────────────────────────────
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
  v_existing        public.roll_master%rowtype;
  v_other_name      text;
  v_item            jsonb;
  v_raw_roll        text;
  v_roll            text;
  v_name            text;
  v_year            text;
  v_section         text;
  v_extra           jsonb;
  v_import_id       text := null;
  v_is_single_repl  boolean := false;
  v_added           int := 0;
  v_updated         int := 0;
  v_unchanged       int := 0;
  v_removed         int := 0;
  v_kept_registered int := 0;
  v_conflicts       jsonb := '[]'::jsonb;
  v_invalid         jsonb := '[]'::jsonb;
  v_incoming_rolls  text[] := array[]::text[];
begin
  if p_mode like 'replace_batch:%' then
    v_import_id := nullif(trim(substr(p_mode, 15)), '');
    if v_import_id is null or char_length(v_import_id) > 80 then
      return jsonb_build_object('ok', false, 'code', 'VALIDATION_ERROR', 'message', 'Invalid replace session import_id.');
    end if;
  elsif p_mode = 'replace' then
    v_is_single_repl := true;
  elsif p_mode <> 'merge' then
    return jsonb_build_object('ok', false, 'code', 'VALIDATION_ERROR', 'message', 'Mode must be merge, replace, or replace_batch:<id>.');
  end if;

  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 500 then
    return jsonb_build_object('ok', false, 'code', 'VALIDATION_ERROR', 'message', 'Batch must be an array of at most 500 rows.');
  end if;

  if not exists (select 1 from public.events where id = p_event_id) then
    return jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', 'Event not found.');
  end if;

  select * into v_branch from public.branches where id = p_branch_id;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', 'Branch not found.');
  end if;

  if v_is_single_repl then
    for v_item in select * from jsonb_array_elements(p_rows)
    loop
      v_raw_roll := trim(coalesce(v_item->>'roll_no', ''));
      if v_raw_roll !~* '^[+-]?\d+(\.\d+)?e\+\d+$' then
        v_roll := public.normalize_roll(v_raw_roll);
        if v_roll ~ '^[A-Z0-9]{3,12}$' then
          v_incoming_rolls := array_append(v_incoming_rolls, v_roll);
        end if;
      end if;
    end loop;

    -- Count & preserve rows that already have a registration so recover_pass keeps master name
    select count(*)::int into v_kept_registered
    from public.roll_master rm
    where rm.event_id = p_event_id
      and rm.branch_id = p_branch_id
      and not (rm.roll_no = any(v_incoming_rolls))
      and exists (
        select 1 from public.registrations r
        where r.event_id = rm.event_id and r.roll_no = rm.roll_no
      );

    delete from public.roll_master rm
    where rm.event_id = p_event_id
      and rm.branch_id = p_branch_id
      and not (rm.roll_no = any(v_incoming_rolls))
      and not exists (
        select 1 from public.registrations r
        where r.event_id = rm.event_id and r.roll_no = rm.roll_no
      );

    get diagnostics v_removed = row_count;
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
        jsonb_build_object('roll_no', v_raw_roll, 'reason', 'Roll number must be 3–12 letters or digits')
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

  insert into public.audit_log (admin_id, admin_name, action, detail)
  values (
    p_admin_id,
    p_admin_name,
    'IMPORT_BRANCH_ROLLS',
    jsonb_build_object(
      'event_id',               p_event_id,
      'branch_id',              p_branch_id,
      'branch_name',            v_branch.name,
      'mode',                   p_mode,
      'force_move',             coalesce(p_force_move, false),
      'added',                  v_added,
      'updated',                v_updated,
      'unchanged',              v_unchanged,
      'removed',                v_removed,
      'kept_registered',        v_kept_registered,
      'conflicts',              jsonb_array_length(v_conflicts),
      'invalid',                jsonb_array_length(v_invalid)
    )
  );

  return jsonb_build_object(
    'ok',                     true,
    'added',                  v_added,
    'updated',                v_updated,
    'unchanged',              v_unchanged,
    'removed',                v_removed,
    'kept_registered',        v_kept_registered,
    'affected_registrations', v_kept_registered,
    'conflicts',              v_conflicts,
    'invalid',                v_invalid
  );
end;
$$;

-- Finalizes a multi-batch `replace_batch:<import_id>` session atomically once all batches succeed.
-- Untagged rows without registrations are removed; registered rows are NEVER deleted.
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
  v_removed         int := 0;
  v_kept_registered int := 0;
begin
  if p_import_id is null or trim(p_import_id) = '' then
    return jsonb_build_object('ok', false, 'code', 'VALIDATION_ERROR', 'message', 'import_id is required.');
  end if;

  select * into v_branch from public.branches where id = p_branch_id;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', 'Branch not found.');
  end if;

  select count(*)::int into v_kept_registered
  from public.roll_master rm
  where rm.event_id = p_event_id
    and rm.branch_id = p_branch_id
    and rm.import_id is distinct from p_import_id
    and exists (
      select 1 from public.registrations r
      where r.event_id = rm.event_id and r.roll_no = rm.roll_no
    );

  delete from public.roll_master rm
  where rm.event_id = p_event_id
    and rm.branch_id = p_branch_id
    and rm.import_id is distinct from p_import_id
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
      'event_id',        p_event_id,
      'branch_id',       p_branch_id,
      'branch_name',     v_branch.name,
      'import_id',       p_import_id,
      'removed',         v_removed,
      'kept_registered', v_kept_registered
    )
  );

  return jsonb_build_object(
    'ok',                     true,
    'removed',                v_removed,
    'kept_registered',        v_kept_registered,
    'affected_registrations', v_kept_registered
  );
end;
$$;

-- Updated clear_branch_rolls: never deletes roll_master rows that have a registration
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

-- ─────────────────────────────────────────
-- 4.  SCHEMA SAFETY NET RPC (`schema_status`)
-- ─────────────────────────────────────────
create or replace function public.schema_status()
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_m001 boolean;
  v_m002 boolean;
  v_m003 boolean;
  v_m004 boolean;
  v_m005 boolean;
  v_m006 boolean;
  v_m007 boolean;
  v_m008 boolean;
  v_m009 boolean;
  v_migrations jsonb;
  v_missing    jsonb;
begin
  v_m001 := (
    to_regclass('public.events') is not null and
    to_regclass('public.branches') is not null and
    to_regclass('public.roll_master') is not null and
    to_regclass('public.registrations') is not null and
    to_regclass('public.admins') is not null and
    to_regclass('public.settings') is not null and
    to_regclass('public.gallery_items') is not null and
    to_regclass('public.audit_log') is not null and
    to_regclass('public.recover_attempts') is not null and
    to_regprocedure('public.register_student(bigint,text,text,text)') is not null
  );

  v_m002 := (
    exists (select 1 from storage.buckets where id = 'gallery') and
    not has_function_privilege('anon', 'public.register_student(bigint,text,text,text)', 'EXECUTE')
  );

  v_m003 := (
    to_regclass('public.login_attempts') is not null and
    exists (
      select 1 from information_schema.columns
      where table_schema = 'public' and table_name = 'branches' and column_name = 'active'
    ) and
    to_regprocedure('public.start_new_event(text,date,text,integer,text,text)') is not null
  );

  v_m004 := (
    has_table_privilege('service_role', 'public.settings', 'SELECT, INSERT, UPDATE, DELETE') and
    not has_table_privilege('anon', 'public.settings', 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE')
  );

  v_m005 := (
    exists (
      select 1 from information_schema.columns
      where table_schema = 'public' and table_name = 'roll_master' and column_name = 'branch_id'
    ) and
    exists (
      select 1 from information_schema.columns
      where table_schema = 'public' and table_name = 'registrations' and column_name = 'branch_id'
    ) and
    to_regprocedure('public.import_branch_rolls(bigint,bigint,text,jsonb,boolean,text,text)') is not null and
    to_regprocedure('public.get_branch_stats(bigint)') is not null
  );

  v_m006 := (
    to_regclass('public.photo_frames') is not null and
    exists (select 1 from storage.buckets where id = 'frames') and
    has_table_privilege('service_role', 'public.photo_frames', 'SELECT, INSERT, UPDATE, DELETE')
  );

  v_m007 := (
    exists (
      select 1 from information_schema.columns
      where table_schema = 'public' and table_name = 'events' and column_name = 'upload_drive_url'
    ) and
    exists (
      select 1 from information_schema.columns
      where table_schema = 'public' and table_name = 'gallery_items' and column_name = 'show_on_homepage'
    )
  );

  v_m008 := (
    to_regclass('public.site_content') is not null and
    to_regclass('public.site_content_revisions') is not null and
    to_regprocedure('public.publish_site_content(bigint,jsonb,text,text,text)') is not null and
    has_table_privilege('service_role', 'public.site_content', 'SELECT, INSERT, UPDATE, DELETE')
  );

  v_m009 := (
    exists (
      select 1 from information_schema.columns
      where table_schema = 'public' and table_name = 'roll_master' and column_name = 'import_id'
    ) and
    to_regprocedure('public.finalize_branch_import(bigint,bigint,text,text,text)') is not null and
    to_regprocedure('public.get_admin_dashboard()') is not null and
    to_regprocedure('public.schema_status()') is not null
  );

  v_migrations := jsonb_build_array(
    jsonb_build_object('id', '001', 'file', '001_init.sql',                              'ok', v_m001),
    jsonb_build_object('id', '002', 'file', '002_security_and_storage.sql',              'ok', v_m002),
    jsonb_build_object('id', '003', 'file', '003_hardening_and_features.sql',            'ok', v_m003),
    jsonb_build_object('id', '004', 'file', '004_table_grants.sql',                      'ok', v_m004),
    jsonb_build_object('id', '005', 'file', '005_branch_student_data.sql',               'ok', v_m005),
    jsonb_build_object('id', '006', 'file', '006_photo_frames.sql',                      'ok', v_m006),
    jsonb_build_object('id', '007', 'file', '007_event_photo_drive.sql',                 'ok', v_m007),
    jsonb_build_object('id', '008', 'file', '008_site_content.sql',                      'ok', v_m008),
    jsonb_build_object('id', '009', 'file', '009_schema_status_and_import_sessions.sql', 'ok', v_m009)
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

-- ─────────────────────────────────────────
-- 5.  SINGLE-ROUND-TRIP ADMIN DASHBOARD RPC (`get_admin_dashboard`)
--     Replaces 11+ PostgREST queries on GET /api/admin/dashboard with 1 SQL call.
-- ─────────────────────────────────────────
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

-- ─────────────────────────────────────────
-- 6.  FUNCTION PRIVILEGE LOCKDOWN
-- ─────────────────────────────────────────
revoke all on function public.preview_branch_conflicts(bigint, bigint, text[])                     from public, anon, authenticated;
revoke all on function public.import_branch_rolls(bigint, bigint, text, jsonb, boolean, text, text) from public, anon, authenticated;
revoke all on function public.finalize_branch_import(bigint, bigint, text, text, text)             from public, anon, authenticated;
revoke all on function public.clear_branch_rolls(bigint, bigint, text, text)                       from public, anon, authenticated;
revoke all on function public.schema_status()                                                      from public, anon, authenticated;
revoke all on function public.get_admin_dashboard()                                                from public, anon, authenticated;

grant execute on function public.preview_branch_conflicts(bigint, bigint, text[])                     to service_role;
grant execute on function public.import_branch_rolls(bigint, bigint, text, jsonb, boolean, text, text) to service_role;
grant execute on function public.finalize_branch_import(bigint, bigint, text, text, text)             to service_role;
grant execute on function public.clear_branch_rolls(bigint, bigint, text, text)                       to service_role;
grant execute on function public.schema_status()                                                      to service_role;
grant execute on function public.get_admin_dashboard()                                                to service_role;
