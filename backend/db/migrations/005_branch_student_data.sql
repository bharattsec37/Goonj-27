-- =============================================================
-- Goonj Pass — Migration 005: Branch-Wise Student Data, Backfills & Branch Stats
-- Run in Supabase SQL Editor AFTER 001, 002, 003, and 004.
-- Non-destructive & idempotent: safe to re-run; drops or deletes NO existing data.
-- =============================================================

-- ─────────────────────────────────────────
-- 1.  NEUTRALIZE UNTOUCHED DEMO SEED PLACEHOLDERS (Phase A2)
--     Only runs if the initial 001 seed event/branches have zero real data.
-- ─────────────────────────────────────────
update public.events e
set
  name              = 'Event Not Configured',
  venue             = 'TBD',
  registration_open = false
where e.name = 'Goonj 2025 — Around the World'
  and not exists (select 1 from public.registrations r where r.event_id = e.id)
  and not exists (select 1 from public.roll_master rm where rm.event_id = e.id);

do $$
begin
  if not exists (select 1 from public.roll_master)
     and not exists (select 1 from public.registrations)
     and (select count(*) from public.branches) = 6
     and exists (select 1 from public.branches where name = 'First Year Engineering')
  then
    update public.branches set active = false;
  end if;
end;
$$;

-- ─────────────────────────────────────────
-- 2.  SCHEMA EXTENSIONS (Single Source of Truth: public.branches)
-- ─────────────────────────────────────────
alter table public.roll_master
  add column if not exists branch_id bigint references public.branches(id) on delete restrict,
  add column if not exists year      text,
  add column if not exists section   text,
  add column if not exists extra     jsonb not null default '{}'::jsonb;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'chk_roll_master_year_len') then
    alter table public.roll_master
      add constraint chk_roll_master_year_len
      check (year is null or char_length(year) <= 20);
  end if;

  if not exists (select 1 from pg_constraint where conname = 'chk_roll_master_section_len') then
    alter table public.roll_master
      add constraint chk_roll_master_section_len
      check (section is null or char_length(section) <= 20);
  end if;

  if not exists (select 1 from pg_constraint where conname = 'chk_roll_master_extra_obj') then
    alter table public.roll_master
      add constraint chk_roll_master_extra_obj
      check (jsonb_typeof(extra) = 'object');
  end if;
end;
$$;

create index if not exists idx_roll_master_event_branch
  on public.roll_master (event_id, branch_id);

alter table public.registrations
  add column if not exists branch_id bigint references public.branches(id) on delete restrict;

create index if not exists idx_reg_event_branch
  on public.registrations (event_id, branch_id);

-- ─────────────────────────────────────────
-- 3.  IDEMPOTENT BACKFILLS
-- ─────────────────────────────────────────
update public.registrations r
set branch_id = b.id
from public.branches b
where r.branch_id is null
  and lower(trim(r.branch)) = lower(trim(b.name));

update public.registrations r
set branch_id = rm.branch_id
from public.roll_master rm
where r.branch_id is null
  and rm.event_id = r.event_id
  and rm.roll_no  = r.roll_no
  and rm.branch_id is not null;

update public.roll_master rm
set branch_id = r.branch_id
from public.registrations r
where rm.branch_id is null
  and r.event_id = rm.event_id
  and r.roll_no  = rm.roll_no
  and r.branch_id is not null;

-- ─────────────────────────────────────────
-- 4.  UPDATED register_student (R2 + R11: branch_id copy & ROLL_BRANCH_MISMATCH)
-- ─────────────────────────────────────────
create or replace function public.register_student(
  p_event_id  bigint,
  p_name      text,
  p_branch    text,
  p_roll_no   text
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_roll      text;
  v_event     public.events%rowtype;
  v_branch    public.branches%rowtype;
  v_master    public.roll_master%rowtype;
  v_count     int;
  v_token     text;
  v_status    text;
begin
  v_roll := public.normalize_roll(p_roll_no);

  select * into v_event
  from public.events
  where id = p_event_id and is_active = true;

  if not found or not v_event.registration_open then
    return jsonb_build_object(
      'ok', false,
      'code', 'REGISTRATION_CLOSED',
      'message', 'Registration is closed.'
    );
  end if;

  select * into v_branch
  from public.branches
  where name = trim(p_branch) and active = true;

  if not found then
    return jsonb_build_object(
      'ok', false,
      'code', 'INVALID_BRANCH',
      'message', 'Please select a valid active branch.'
    );
  end if;

  select * into v_master
  from public.roll_master
  where event_id = p_event_id and roll_no = v_roll;

  if not found then
    return jsonb_build_object(
      'ok', false,
      'code', 'ROLL_NOT_FOUND',
      'message', 'Roll no. not found. Check your ID card or contact the committee.'
    );
  end if;

  if v_master.branch_id is not null and v_master.branch_id <> v_branch.id then
    return jsonb_build_object(
      'ok', false,
      'code', 'ROLL_BRANCH_MISMATCH',
      'message', 'Roll number does not belong to the selected branch. Check your branch or contact the committee.'
    );
  end if;

  if exists (
    select 1 from public.registrations
    where event_id = p_event_id and roll_no = v_roll
  ) then
    return jsonb_build_object(
      'ok', false,
      'code', 'ALREADY_REGISTERED',
      'message', 'This roll number is already registered.'
    );
  end if;

  -- Serialize concurrent capacity check per event (R2)
  select * into v_event
  from public.events
  where id = p_event_id
  for update;

  select count(*) into v_count
  from public.registrations
  where event_id = p_event_id and status = 'confirmed';

  if v_count < v_event.pass_limit then
    v_status := 'confirmed';
  else
    v_status := 'waiting';
  end if;

  v_token := encode(gen_random_bytes(16), 'hex');

  insert into public.registrations (
    event_id, name, branch, branch_id, roll_no, pass_token, status
  )
  values (
    p_event_id,
    trim(p_name),
    v_branch.name,
    coalesce(v_master.branch_id, v_branch.id),
    v_roll,
    v_token,
    v_status
  );

  return jsonb_build_object(
    'ok',         true,
    'status',     v_status,
    'pass_token', v_token
  );

exception
  when unique_violation then
    return jsonb_build_object(
      'ok', false,
      'code', 'ALREADY_REGISTERED',
      'message', 'This roll number is already registered.'
    );
end;
$$;

-- Canonical branch resolution for recover_pass, lookup_pass, and mark_attended (Rule #3 + F1)
create or replace function public.recover_pass(
  p_roll_no   text,
  p_name      text,
  p_event_id  bigint
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_roll        text;
  v_name_norm   text;
  v_master      public.roll_master%rowtype;
  v_att         public.recover_attempts%rowtype;
  v_reg         public.registrations%rowtype;
  v_branch_name text;
begin
  if not exists (select 1 from public.events where id = p_event_id) then
    return jsonb_build_object(
      'ok', false,
      'code', 'ROLL_NOT_FOUND',
      'message', 'Roll no. not found. Check your ID card or contact the committee.'
    );
  end if;

  v_roll      := public.normalize_roll(p_roll_no);
  v_name_norm := lower(regexp_replace(trim(p_name), '\s+', ' ', 'g'));

  perform pg_advisory_xact_lock(p_event_id::int, hashtext(v_roll));

  select * into v_att
  from public.recover_attempts
  where roll_no = v_roll and event_id = p_event_id
  for update;

  if found then
    if now() - v_att.window_start > interval '15 minutes' then
      update public.recover_attempts
      set fails = 0, window_start = now()
      where roll_no = v_roll and event_id = p_event_id;
      v_att.fails := 0;
    elsif v_att.fails >= 5 then
      return jsonb_build_object(
        'ok',      false,
        'code',    'RECOVER_LOCKED',
        'message', 'Too many wrong attempts. Please wait 15 minutes and try again.'
      );
    end if;
  end if;

  select * into v_master
  from public.roll_master
  where event_id = p_event_id and roll_no = v_roll;

  if not found then
    insert into public.recover_attempts (roll_no, event_id, fails, window_start)
    values (v_roll, p_event_id, 1, now())
    on conflict (roll_no, event_id) do update
      set fails = public.recover_attempts.fails + 1;

    return jsonb_build_object(
      'ok',      false,
      'code',    'ROLL_NOT_FOUND',
      'message', 'Roll no. not found. Check your ID card or contact the committee.'
    );
  end if;

  if v_master.name is null then
    return jsonb_build_object(
      'ok',      false,
      'code',    'NO_MASTER_NAME',
      'message', 'Contact the committee desk to reset your pass.'
    );
  end if;

  if lower(regexp_replace(trim(v_master.name), '\s+', ' ', 'g')) != v_name_norm then
    insert into public.recover_attempts (roll_no, event_id, fails, window_start)
    values (v_roll, p_event_id, 1, now())
    on conflict (roll_no, event_id) do update
      set fails = public.recover_attempts.fails + 1;

    return jsonb_build_object(
      'ok',      false,
      'code',    'NAME_MISMATCH',
      'message', 'Name does not match our records. Check spelling or contact the committee.'
    );
  end if;

  insert into public.recover_attempts (roll_no, event_id, fails, window_start)
  values (v_roll, p_event_id, 0, now())
  on conflict (roll_no, event_id) do update set fails = 0;

  select * into v_reg
  from public.registrations
  where event_id = p_event_id and roll_no = v_roll;

  if not found then
    return jsonb_build_object(
      'ok',      false,
      'code',    'NOT_REGISTERED',
      'message', 'No registration found for this roll number.'
    );
  end if;

  if v_reg.branch_id is not null then
    select name into v_branch_name from public.branches where id = v_reg.branch_id;
  end if;

  return jsonb_build_object(
    'ok',         true,
    'pass_token', v_reg.pass_token,
    'name',       v_reg.name,
    'branch',     coalesce(v_branch_name, v_reg.branch),
    'roll_no',    v_reg.roll_no,
    'status',     v_reg.status
  );
end;
$$;

create or replace function public.lookup_pass(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_reg         public.registrations%rowtype;
  v_branch_name text;
begin
  select * into v_reg from public.registrations where pass_token = p_token;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'NOT_FOUND');
  end if;

  if v_reg.branch_id is not null then
    select name into v_branch_name from public.branches where id = v_reg.branch_id;
  end if;

  return jsonb_build_object(
    'ok',      true,
    'status',  v_reg.status,
    'name',    v_reg.name,
    'roll_no', v_reg.roll_no,
    'branch',  coalesce(v_branch_name, v_reg.branch)
  );
end;
$$;

create or replace function public.mark_attended(
  p_token      text,
  p_admin_id   text,
  p_admin_name text
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_reg         public.registrations%rowtype;
  v_master      public.roll_master%rowtype;
  v_branch_name text;
  v_rows        int;
begin
  select * into v_reg from public.registrations where pass_token = p_token;

  if not found then
    return jsonb_build_object(
      'ok', false,
      'code', 'INVALID_QR',
      'message', 'QR code not recognised.'
    );
  end if;

  if v_reg.branch_id is not null then
    select name into v_branch_name from public.branches where id = v_reg.branch_id;
  end if;

  select * into v_master
  from public.roll_master
  where event_id = v_reg.event_id and roll_no = v_reg.roll_no;

  if v_reg.status = 'waiting' then
    return jsonb_build_object(
      'ok',      false,
      'code',    'NOT_CONFIRMED',
      'message', 'This pass is on the waiting list and has not been confirmed.',
      'name',    v_reg.name,
      'roll_no', v_reg.roll_no,
      'branch',  coalesce(v_branch_name, v_reg.branch),
      'year',    v_master.year,
      'section', v_master.section
    );
  end if;

  if v_reg.attended_at is not null then
    return jsonb_build_object(
      'ok',          false,
      'code',        'ALREADY_ENTERED',
      'message',     'Already entered.',
      'attended_at', v_reg.attended_at,
      'attended_by', v_reg.attended_by,
      'name',        v_reg.name,
      'roll_no',     v_reg.roll_no,
      'branch',      coalesce(v_branch_name, v_reg.branch),
      'year',        v_master.year,
      'section',     v_master.section
    );
  end if;

  update public.registrations
  set attended_at = now(), attended_by = p_admin_id
  where pass_token = p_token
    and status = 'confirmed'
    and attended_at is null;

  get diagnostics v_rows = row_count;

  if v_rows = 0 then
    select * into v_reg from public.registrations where pass_token = p_token;
    return jsonb_build_object(
      'ok',          false,
      'code',        'ALREADY_ENTERED',
      'message',     'Already entered (concurrent scan).',
      'attended_at', v_reg.attended_at,
      'attended_by', v_reg.attended_by,
      'name',        v_reg.name,
      'roll_no',     v_reg.roll_no,
      'branch',      coalesce(v_branch_name, v_reg.branch),
      'year',        v_master.year,
      'section',     v_master.section
    );
  end if;

  insert into public.audit_log (admin_id, admin_name, action, detail)
  values (
    p_admin_id,
    p_admin_name,
    'MARK_ATTENDED',
    jsonb_build_object('token', left(p_token, 8) || '…', 'roll_no', v_reg.roll_no, 'name', v_reg.name)
  );

  return jsonb_build_object(
    'ok',      true,
    'name',    v_reg.name,
    'roll_no', v_reg.roll_no,
    'branch',  coalesce(v_branch_name, v_reg.branch),
    'year',    v_master.year,
    'section', v_master.section
  );
end;
$$;

-- ─────────────────────────────────────────
-- 5.  TRANSACTIONAL BATCH IMPORT RPC (F1 / R12)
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
  v_branch         public.branches%rowtype;
  v_existing       public.roll_master%rowtype;
  v_other_name     text;
  v_item           jsonb;
  v_raw_roll       text;
  v_roll           text;
  v_name           text;
  v_year           text;
  v_section        text;
  v_extra          jsonb;
  v_added          int := 0;
  v_updated        int := 0;
  v_unchanged      int := 0;
  v_removed        int := 0;
  v_affected_regs  int := 0;
  v_conflicts      jsonb := '[]'::jsonb;
  v_invalid        jsonb := '[]'::jsonb;
  v_incoming_rolls text[] := array[]::text[];
begin
  if p_mode not in ('merge', 'replace') then
    return jsonb_build_object('ok', false, 'code', 'VALIDATION_ERROR', 'message', 'Mode must be merge or replace.');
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

  if p_mode = 'replace' then
    for v_item in select * from jsonb_array_elements(p_rows)
    loop
      v_raw_roll := coalesce(v_item->>'roll_no', '');
      v_roll := public.normalize_roll(v_raw_roll);
      if v_roll ~ '^[A-Z0-9]{3,12}$' then
        v_incoming_rolls := array_append(v_incoming_rolls, v_roll);
      end if;
    end loop;

    select count(*) into v_affected_regs
    from public.registrations
    where event_id = p_event_id
      and branch_id = p_branch_id
      and not (roll_no = any(v_incoming_rolls));

    delete from public.roll_master
    where event_id = p_event_id
      and branch_id = p_branch_id
      and not (roll_no = any(v_incoming_rolls));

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

    if v_raw_roll ~* '^\d+(\.\d+)?e[+-]?\d+$' then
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
      insert into public.roll_master (event_id, roll_no, name, branch_id, year, section, extra)
      values (p_event_id, v_roll, v_name, p_branch_id, v_year, v_section, v_extra);
      v_added := v_added + 1;
    elsif v_existing.branch_id is not null and v_existing.branch_id <> p_branch_id then
      if coalesce(p_force_move, false) then
        update public.roll_master
        set branch_id = p_branch_id,
            name      = v_name,
            year      = v_year,
            section   = v_section,
            extra     = v_extra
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
        v_unchanged := v_unchanged + 1;
      else
        update public.roll_master
        set branch_id = p_branch_id,
            name      = v_name,
            year      = v_year,
            section   = v_section,
            extra     = v_extra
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
      'conflicts',              jsonb_array_length(v_conflicts),
      'invalid',                jsonb_array_length(v_invalid),
      'affected_registrations', v_affected_regs
    )
  );

  return jsonb_build_object(
    'ok',                     true,
    'added',                  v_added,
    'updated',                v_updated,
    'unchanged',              v_unchanged,
    'removed',                v_removed,
    'affected_registrations', v_affected_regs,
    'conflicts',              v_conflicts,
    'invalid',                v_invalid
  );
end;
$$;

-- Super-Admin clear of one branch's roll_master rows (registrations remain intact)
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
  v_branch    public.branches%rowtype;
  v_deleted   int := 0;
  v_reg_count int := 0;
begin
  select * into v_branch from public.branches where id = p_branch_id;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', 'Branch not found.');
  end if;

  select count(*) into v_reg_count
  from public.registrations
  where event_id = p_event_id and branch_id = p_branch_id;

  delete from public.roll_master
  where event_id = p_event_id and branch_id = p_branch_id;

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
      'preserved_registrations', v_reg_count
    )
  );

  return jsonb_build_object(
    'ok',                      true,
    'deleted',                 v_deleted,
    'preserved_registrations', v_reg_count
  );
end;
$$;

-- ─────────────────────────────────────────
-- 6.  SINGLE-QUERY AGGREGATE BRANCH STATS RPC (F2 / R13)
-- ─────────────────────────────────────────
create or replace function public.get_branch_stats(p_event_id bigint)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_event    public.events%rowtype;
  v_branches jsonb;
  v_totals   jsonb;
begin
  select * into v_event from public.events where id = p_event_id;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', 'Event not found.');
  end if;

  with rm_counts as (
    select branch_id, count(*)::int as in_master
    from public.roll_master
    where event_id = p_event_id
    group by branch_id
  ),
  reg_counts as (
    select
      branch_id,
      count(*)::int                                            as registered,
      count(*) filter (where status = 'confirmed')::int        as confirmed,
      count(*) filter (where status = 'waiting')::int          as waiting,
      count(*) filter (where attended_at is not null)::int     as attended
    from public.registrations
    where event_id = p_event_id
    group by branch_id
  ),
  per_branch as (
    select
      b.id                                   as branch_id,
      b.name                                 as name,
      b.active                               as active,
      b.sort                                 as sort,
      coalesce(rm.in_master, 0)              as in_master,
      coalesce(rg.registered, 0)             as registered,
      coalesce(rg.confirmed, 0)              as confirmed,
      coalesce(rg.waiting, 0)                as waiting,
      coalesce(rg.attended, 0)               as attended
    from public.branches b
    left join rm_counts rm on rm.branch_id = b.id
    left join reg_counts rg on rg.branch_id = b.id

    union all

    select
      null::bigint                           as branch_id,
      'Unassigned'::text                     as name,
      false                                  as active,
      999999                                 as sort,
      coalesce(rm.in_master, 0)              as in_master,
      coalesce(rg.registered, 0)             as registered,
      coalesce(rg.confirmed, 0)              as confirmed,
      coalesce(rg.waiting, 0)                as waiting,
      coalesce(rg.attended, 0)               as attended
    from (select 1) dummy
    left join rm_counts rm on rm.branch_id is null
    left join reg_counts rg on rg.branch_id is null
    where coalesce(rm.in_master, 0) > 0 or coalesce(rg.registered, 0) > 0
  )
  select
    coalesce(
      jsonb_agg(
        jsonb_build_object(
          'branch_id',  pb.branch_id,
          'name',       pb.name,
          'active',     pb.active,
          'sort',       pb.sort,
          'in_master',  pb.in_master,
          'registered', pb.registered,
          'confirmed',  pb.confirmed,
          'waiting',    pb.waiting,
          'attended',   pb.attended
        )
        order by pb.registered desc, pb.sort asc, pb.name asc
      ),
      '[]'::jsonb
    ),
    jsonb_build_object(
      'in_master',  coalesce(sum(pb.in_master), 0)::int,
      'registered', coalesce(sum(pb.registered), 0)::int,
      'confirmed',  coalesce(sum(pb.confirmed), 0)::int,
      'waiting',    coalesce(sum(pb.waiting), 0)::int,
      'attended',   coalesce(sum(pb.attended), 0)::int,
      'limit',      v_event.pass_limit
    )
  into v_branches, v_totals
  from per_branch pb;

  return jsonb_build_object(
    'ok',       true,
    'event_id', p_event_id,
    'branches', v_branches,
    'totals',   v_totals
  );
end;
$$;

-- ─────────────────────────────────────────
-- 7.  FUNCTION PRIVILEGE LOCKDOWN
-- ─────────────────────────────────────────
revoke all on function public.register_student(bigint, text, text, text)                           from public, anon, authenticated;
revoke all on function public.recover_pass(text, text, bigint)                                     from public, anon, authenticated;
revoke all on function public.lookup_pass(text)                                                    from public, anon, authenticated;
revoke all on function public.mark_attended(text, text, text)                                      from public, anon, authenticated;
revoke all on function public.import_branch_rolls(bigint, bigint, text, jsonb, boolean, text, text) from public, anon, authenticated;
revoke all on function public.clear_branch_rolls(bigint, bigint, text, text)                       from public, anon, authenticated;
revoke all on function public.get_branch_stats(bigint)                                             from public, anon, authenticated;

grant execute on function public.register_student(bigint, text, text, text)                           to service_role;
grant execute on function public.recover_pass(text, text, bigint)                                     to service_role;
grant execute on function public.lookup_pass(text)                                                    to service_role;
grant execute on function public.mark_attended(text, text, text)                                      to service_role;
grant execute on function public.import_branch_rolls(bigint, bigint, text, jsonb, boolean, text, text) to service_role;
grant execute on function public.clear_branch_rolls(bigint, bigint, text, text)                       to service_role;
grant execute on function public.get_branch_stats(bigint)                                             to service_role;
