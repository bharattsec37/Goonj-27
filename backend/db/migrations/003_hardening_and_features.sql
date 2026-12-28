-- =============================================================
-- Goonj Pass — Migration 003: Schema Hardening, Branches/Event Management & Persistent Login Limiter
-- Run in Supabase SQL Editor AFTER 001_init.sql and 002_security_and_storage.sql.
-- Non-destructive: no tables or rows are removed.
-- =============================================================

-- ─────────────────────────────────────────
-- 1.  SCHEMA & CONSTRAINTS
-- ─────────────────────────────────────────

-- Branches can be deactivated without breaking historical registrations
alter table public.branches
  add column if not exists active boolean not null default true;

-- Guarantee at most one active event at any point in time (N8)
create unique index if not exists idx_events_single_active
  on public.events ((is_active))
  where is_active = true;

-- Enforce normalized roll_no format at the database boundary (R1)
do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'chk_roll_master_normalized'
  ) then
    alter table public.roll_master
      add constraint chk_roll_master_normalized
      check (roll_no ~ '^[A-Z0-9]{3,12}$') not valid;
    alter table public.roll_master validate constraint chk_roll_master_normalized;
  end if;

  if not exists (
    select 1 from pg_constraint where conname = 'chk_registrations_roll_normalized'
  ) then
    alter table public.registrations
      add constraint chk_registrations_roll_normalized
      check (roll_no ~ '^[A-Z0-9]{3,12}$') not valid;
    alter table public.registrations validate constraint chk_registrations_roll_normalized;
  end if;
end;
$$;

-- Persistent login rate-limiter table so counters survive serverless cold starts (R7 / N2)
create table if not exists public.login_attempts (
  ip           text        not null,
  admin_id     text        not null,
  fails        int         not null default 0 check (fails >= 0),
  window_start timestamptz not null default now(),
  primary key (ip, admin_id)
);

create index if not exists idx_login_attempts_window
  on public.login_attempts (window_start);

alter table public.login_attempts enable row level security;

-- Separate Super Admin password hash + per-role session version counters (N3 & Section 7.6)
insert into public.settings (key, value) values
  ('super_password_hash', '$UNCONFIGURED'),
  ('admin_pwd_version',   '1'),
  ('super_pwd_version',   '1')
on conflict (key) do nothing;

-- ─────────────────────────────────────────
-- 2.  EXPLICIT search_path ON EXISTING FUNCTIONS
-- ─────────────────────────────────────────
alter function public.normalize_roll(text)
  set search_path = public, extensions;
alter function public.register_student(bigint, text, text, text)
  set search_path = public, extensions;
alter function public.recover_pass(text, text, bigint)
  set search_path = public, extensions;
alter function public.approve_waiting(uuid, text, text)
  set search_path = public, extensions;
alter function public.mark_attended(text, text, text)
  set search_path = public, extensions;
alter function public.lookup_pass(text)
  set search_path = public, extensions;
alter function public.set_pass_limit(bigint, int, text, text)
  set search_path = public, extensions;
alter function public.reset_pass(text, bigint, text, text)
  set search_path = public, extensions;

-- ─────────────────────────────────────────
-- 3.  UPDATED & NEW SECURITY DEFINER FUNCTIONS
-- ─────────────────────────────────────────

-- R2 + N9: register_student now also validates that p_branch is an active branch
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
  v_count     int;
  v_token     text;
  v_status    text;
begin
  v_roll := public.normalize_roll(p_roll_no);

  select * into v_event
  from public.events
  where id = p_event_id and is_active = true;

  if not found then
    return jsonb_build_object(
      'ok', false,
      'code', 'REGISTRATION_CLOSED',
      'message', 'Registration is not available right now.'
    );
  end if;

  if not v_event.registration_open then
    return jsonb_build_object(
      'ok', false,
      'code', 'REGISTRATION_CLOSED',
      'message', 'Registration is closed.'
    );
  end if;

  if not exists (
    select 1 from public.branches
    where name = trim(p_branch) and active = true
  ) then
    return jsonb_build_object(
      'ok', false,
      'code', 'INVALID_BRANCH',
      'message', 'Please select a valid active branch.'
    );
  end if;

  if not exists (
    select 1 from public.roll_master
    where event_id = p_event_id and roll_no = v_roll
  ) then
    return jsonb_build_object(
      'ok', false,
      'code', 'ROLL_NOT_FOUND',
      'message', 'Roll no. not found. Check your ID card or contact the committee.'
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

  -- Serialize concurrent capacity checks per event (R2)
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

  insert into public.registrations (event_id, name, branch, roll_no, pass_token, status)
  values (p_event_id, trim(p_name), trim(p_branch), v_roll, v_token, v_status);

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

-- R6 + N6: recover_pass serialized per (event_id, roll_no) via advisory lock and
-- counts unknown-roll probes against the 5-attempt window to prevent enumeration floods.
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
  v_roll      text;
  v_name_norm text;
  v_master    public.roll_master%rowtype;
  v_att       public.recover_attempts%rowtype;
  v_reg       public.registrations%rowtype;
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

  return jsonb_build_object(
    'ok',         true,
    'pass_token', v_reg.pass_token,
    'name',       v_reg.name,
    'branch',     v_reg.branch,
    'roll_no',    v_reg.roll_no,
    'status',     v_reg.status
  );
end;
$$;

-- A7 + N8: Atomic start_new_event (deactivates previous event, creates new active event, writes audit log)
create or replace function public.start_new_event(
  p_name       text,
  p_event_date date,
  p_venue      text,
  p_pass_limit int,
  p_admin_id   text,
  p_admin_name text
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_new_id bigint;
begin
  if p_pass_limit is null or p_pass_limit < 1 then
    return jsonb_build_object(
      'ok', false,
      'code', 'VALIDATION_ERROR',
      'message', 'Pass limit must be a positive integer.'
    );
  end if;

  update public.events
  set is_active = false, registration_open = false
  where is_active = true;

  insert into public.events (name, event_date, venue, pass_limit, registration_open, is_active)
  values (trim(p_name), p_event_date, trim(p_venue), p_pass_limit, false, true)
  returning id into v_new_id;

  insert into public.audit_log (admin_id, admin_name, action, detail)
  values (
    p_admin_id,
    p_admin_name,
    'START_NEW_EVENT',
    jsonb_build_object(
      'id',         v_new_id,
      'name',       trim(p_name),
      'event_date', p_event_date,
      'venue',      trim(p_venue),
      'pass_limit', p_pass_limit
    )
  );

  return jsonb_build_object('ok', true, 'event_id', v_new_id);
end;
$$;

-- R7 + N2: Persistent login rate limiting (5 failed attempts per 15 minutes per IP + Admin ID)
create or replace function public.login_is_locked(
  p_ip       text,
  p_admin_id text
)
returns boolean
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_att public.login_attempts%rowtype;
begin
  select * into v_att
  from public.login_attempts
  where ip = p_ip and admin_id = p_admin_id;

  if not found then
    return false;
  end if;

  if now() - v_att.window_start > interval '15 minutes' then
    return false;
  end if;

  return v_att.fails >= 5;
end;
$$;

create or replace function public.login_record_failure(
  p_ip       text,
  p_admin_id text
)
returns int
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_fails int;
begin
  insert into public.login_attempts (ip, admin_id, fails, window_start)
  values (p_ip, p_admin_id, 1, now())
  on conflict (ip, admin_id) do update
    set fails = case
                  when now() - public.login_attempts.window_start > interval '15 minutes' then 1
                  else public.login_attempts.fails + 1
                end,
        window_start = case
                         when now() - public.login_attempts.window_start > interval '15 minutes' then now()
                         else public.login_attempts.window_start
                       end
  returning fails into v_fails;

  return v_fails;
end;
$$;

create or replace function public.login_clear(
  p_ip       text,
  p_admin_id text
)
returns void
language plpgsql
security definer
set search_path = public, extensions
as $$
begin
  update public.login_attempts
  set fails = 0, window_start = now()
  where ip = p_ip and admin_id = p_admin_id;
end;
$$;

-- ─────────────────────────────────────────
-- 4.  PRIVILEGE LOCKDOWN ON UPDATED & NEW FUNCTIONS
-- ─────────────────────────────────────────
revoke all on function public.register_student(bigint, text, text, text)             from public, anon, authenticated;
revoke all on function public.recover_pass(text, text, bigint)                       from public, anon, authenticated;
revoke all on function public.start_new_event(text, date, text, int, text, text)     from public, anon, authenticated;
revoke all on function public.login_is_locked(text, text)                            from public, anon, authenticated;
revoke all on function public.login_record_failure(text, text)                       from public, anon, authenticated;
revoke all on function public.login_clear(text, text)                                from public, anon, authenticated;

grant execute on function public.register_student(bigint, text, text, text)           to service_role;
grant execute on function public.recover_pass(text, text, bigint)                     to service_role;
grant execute on function public.start_new_event(text, date, text, int, text, text)   to service_role;
grant execute on function public.login_is_locked(text, text)                          to service_role;
grant execute on function public.login_record_failure(text, text)                     to service_role;
grant execute on function public.login_clear(text, text)                              to service_role;
