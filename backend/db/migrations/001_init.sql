-- =============================================================
-- Goonj Pass — initial migration
-- Run once in Supabase SQL Editor (project: Mumbai / ap-south-1)
-- =============================================================

-- ─────────────────────────────────────────
-- 0.  Helpers
-- ─────────────────────────────────────────
create extension if not exists "pgcrypto";   -- gen_random_bytes, gen_random_uuid

-- ─────────────────────────────────────────
-- 1.  TABLES
-- ─────────────────────────────────────────

-- Events (one is active at a time)
create table events (
  id               bigint generated always as identity primary key,
  name             text        not null,
  event_date       date        not null,
  venue            text        not null,
  pass_limit       int         not null check (pass_limit > 0),
  registration_open bool       not null default false,
  is_active        bool        not null default false,
  created_at       timestamptz not null default now()
);

-- Branches (editable by next year's team via seed or admin)
create table branches (
  id   bigint generated always as identity primary key,
  name text   not null unique,
  sort int    not null default 0
);

-- Roll master: allowed roll numbers for the active event (names optional)
create table roll_master (
  event_id bigint not null references events(id) on delete cascade,
  roll_no  text   not null,  -- stored NORMALIZED: trimmed, no inner spaces, UPPERCASE
  name     text,             -- optional; used for recover_pass name check
  primary key (event_id, roll_no)
);

-- Registrations
create table registrations (
  id          uuid        not null default gen_random_uuid() primary key,
  event_id    bigint      not null references events(id) on delete cascade,
  name        text        not null,
  branch      text        not null,
  roll_no     text        not null,  -- normalized
  pass_token  text        not null unique,
  status      text        not null check (status in ('confirmed','waiting')),
  created_at  timestamptz not null default now(),
  approved_by text,
  approved_at timestamptz,
  attended_at timestamptz,
  attended_by text,
  unique (event_id, roll_no)
);

-- Admins (each has own ID and name; all share one bcrypt password from settings)
create table admins (
  id         text        primary key,
  name       text        not null,
  is_super   bool        not null default false,
  active     bool        not null default true,
  created_at timestamptz not null default now(),
  last_login timestamptz,
  last_seen  timestamptz
);

-- Settings: key/value store (admin password hash lives here)
create table settings (
  key   text primary key,
  value text not null
);

-- Admin login history (for audit / rate limiting log)
create table admin_logins (
  id         bigint generated always as identity primary key,
  admin_id   text        not null references admins(id) on delete cascade,
  ip         text        not null,
  user_agent text,
  at         timestamptz not null default now()
);

-- Gallery items managed by admins
create table gallery_items (
  id         bigint generated always as identity primary key,
  kind       text        not null check (kind in ('photo','link')),
  title      text        not null,
  thumb_path text,        -- storage path for photo thumb
  full_path  text,        -- storage path for full photo
  url        text,        -- for Drive links
  sort       int          not null default 0,
  created_at timestamptz  not null default now()
);

-- Audit log: every admin write
create table audit_log (
  id         bigint generated always as identity primary key,
  at         timestamptz not null default now(),
  admin_id   text        not null,
  admin_name text        not null,
  action     text        not null,
  detail     jsonb       not null default '{}'
);

-- Recover attempts: brute-force guard for "Get my pass back"
create table recover_attempts (
  roll_no      text   not null,
  event_id     bigint not null references events(id) on delete cascade,
  fails        int    not null default 0,
  window_start timestamptz not null default now(),
  primary key (roll_no, event_id)
);

-- ─────────────────────────────────────────
-- 2.  INDEXES
-- ─────────────────────────────────────────
create index idx_reg_pass_token          on registrations (pass_token);
create index idx_reg_event_status_created on registrations (event_id, status, created_at);
create index idx_reg_event_attended       on registrations (event_id, attended_at);
create index idx_audit_at                on audit_log (at desc);
create index idx_gallery_sort            on gallery_items (sort);

-- ─────────────────────────────────────────
-- 3.  ROW LEVEL SECURITY
--     Enabled on every table, NO policies.
--     Service-role key bypasses RLS → only
--     server code can reach the database.
-- ─────────────────────────────────────────
alter table events           enable row level security;
alter table branches         enable row level security;
alter table roll_master      enable row level security;
alter table registrations    enable row level security;
alter table admins           enable row level security;
alter table settings         enable row level security;
alter table admin_logins     enable row level security;
alter table gallery_items    enable row level security;
alter table audit_log        enable row level security;
alter table recover_attempts enable row level security;

-- ─────────────────────────────────────────
-- 4.  SEED DATA
-- ─────────────────────────────────────────

-- Active event
insert into events (name, event_date, venue, pass_limit, registration_open, is_active)
values (
  'Goonj 2025 — Around the World',
  '2025-02-15',
  'College Auditorium, Main Campus',
  500,
  false,
  true
);

-- Branches (edit to match your college departments)
insert into branches (name, sort) values
  ('Computer Science',          1),
  ('Information Technology',    2),
  ('Electronics & TC',          3),
  ('Mechanical',                4),
  ('Civil',                     5),
  ('First Year Engineering',    6);

-- Super admin seed row
-- Password is set separately via SETUP.md (bcrypt hash stored in settings).
-- DO NOT put a real hash here; run the command in docs/SETUP.md after deploy.
insert into admins (id, name, is_super, active)
values ('SUPER01', 'Super Admin', true, true);

-- Placeholder password hash (MUST be replaced before going live)
-- See docs/SETUP.md → "Set the admin password" for exact steps.
insert into settings (key, value)
values ('admin_password_hash', '$REPLACE_WITH_BCRYPT_HASH');

-- ─────────────────────────────────────────
-- 5.  RPC FUNCTIONS
-- ─────────────────────────────────────────

-- ── Helper: normalize roll number (R1) ──────────────────────
create or replace function normalize_roll(p text)
returns text
language sql
immutable
security definer
set search_path = public
as $$
  select upper(regexp_replace(trim(p), '\s+', '', 'g'))
$$;

-- ── R2: register_student ────────────────────────────────────
-- Atomic, transactional, exactly-once registration.
-- Returns: (status text, pass_token text, error_code text)
create or replace function register_student(
  p_event_id  bigint,
  p_name      text,
  p_branch    text,
  p_roll_no   text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_roll      text;
  v_event     events%rowtype;
  v_count     int;
  v_token     text;
  v_status    text;
begin
  -- R1: normalize roll
  v_roll := normalize_roll(p_roll_no);

  -- Check registration is open
  select * into v_event from events where id = p_event_id and is_active = true;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'REGISTRATION_CLOSED',
      'message', 'Registration is not available right now.');
  end if;
  if not v_event.registration_open then
    return jsonb_build_object('ok', false, 'code', 'REGISTRATION_CLOSED',
      'message', 'Registration is closed.');
  end if;

  -- Roll must exist in roll_master
  if not exists (
    select 1 from roll_master
    where event_id = p_event_id and roll_no = v_roll
  ) then
    return jsonb_build_object('ok', false, 'code', 'ROLL_NOT_FOUND',
      'message', 'Roll no. not found. Check your ID card or contact the committee.');
  end if;

  -- Not already registered
  if exists (
    select 1 from registrations
    where event_id = p_event_id and roll_no = v_roll
  ) then
    return jsonb_build_object('ok', false, 'code', 'ALREADY_REGISTERED',
      'message', 'This roll number is already registered.');
  end if;

  -- Lock event row to serialize concurrent registrations (R2)
  select * into v_event from events where id = p_event_id for update;

  -- Count confirmed passes
  select count(*) into v_count
  from registrations
  where event_id = p_event_id and status = 'confirmed';

  -- Decide status
  if v_count < v_event.pass_limit then
    v_status := 'confirmed';
  else
    v_status := 'waiting';
  end if;

  -- Generate 128-bit random token (hex)
  v_token := encode(gen_random_bytes(16), 'hex');

  -- Insert registration
  insert into registrations (event_id, name, branch, roll_no, pass_token, status)
  values (p_event_id, trim(p_name), p_branch, v_roll, v_token, v_status);

  return jsonb_build_object(
    'ok',         true,
    'status',     v_status,
    'pass_token', v_token
  );

exception
  -- Duplicate roll: race condition caught by unique constraint
  when unique_violation then
    return jsonb_build_object('ok', false, 'code', 'ALREADY_REGISTERED',
      'message', 'This roll number is already registered.');
end;
$$;

-- ── R6: recover_pass ────────────────────────────────────────
-- Restores pass if roll + name match the roll_master record.
-- Max 5 wrong attempts per roll per 15 min.
create or replace function recover_pass(
  p_roll_no   text,
  p_name      text,
  p_event_id  bigint
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_roll      text;
  v_name_norm text;
  v_master    roll_master%rowtype;
  v_att       recover_attempts%rowtype;
  v_reg       registrations%rowtype;
begin
  v_roll      := normalize_roll(p_roll_no);
  -- Normalize name: lowercase, collapse whitespace
  v_name_norm := lower(regexp_replace(trim(p_name), '\s+', ' ', 'g'));

  -- Fetch or create attempt record
  select * into v_att
  from recover_attempts
  where roll_no = v_roll and event_id = p_event_id
  for update;

  if found then
    -- Reset window if older than 15 min
    if now() - v_att.window_start > interval '15 minutes' then
      update recover_attempts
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

  -- Roll must exist in roll_master
  select * into v_master
  from roll_master
  where event_id = p_event_id and roll_no = v_roll;

  if not found then
    return jsonb_build_object('ok', false, 'code', 'ROLL_NOT_FOUND',
      'message', 'Roll no. not found. Check your ID card or contact the committee.');
  end if;

  -- If master has no name, refuse and ask student to visit desk
  if v_master.name is null then
    return jsonb_build_object(
      'ok',      false,
      'code',    'NO_MASTER_NAME',
      'message', 'Contact the committee desk to reset your pass.'
    );
  end if;

  -- Compare name (case + space insensitive)
  if lower(regexp_replace(trim(v_master.name), '\s+', ' ', 'g')) != v_name_norm then
    -- Increment fail counter
    insert into recover_attempts (roll_no, event_id, fails, window_start)
    values (v_roll, p_event_id, 1, now())
    on conflict (roll_no, event_id) do update
      set fails = recover_attempts.fails + 1;

    return jsonb_build_object(
      'ok',      false,
      'code',    'NAME_MISMATCH',
      'message', 'Name does not match our records. Check spelling or contact the committee.'
    );
  end if;

  -- Reset fail counter on success
  insert into recover_attempts (roll_no, event_id, fails, window_start)
  values (v_roll, p_event_id, 0, now())
  on conflict (roll_no, event_id) do update set fails = 0;

  -- Fetch registration
  select * into v_reg
  from registrations
  where event_id = p_event_id and roll_no = v_roll;

  if not found then
    return jsonb_build_object('ok', false, 'code', 'NOT_REGISTERED',
      'message', 'No registration found for this roll number.');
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

-- ── R4: approve_waiting ──────────────────────────────────────
create or replace function approve_waiting(
  p_reg_id     uuid,
  p_admin_id   text,
  p_admin_name text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_reg registrations%rowtype;
begin
  select * into v_reg from registrations where id = p_reg_id;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'NOT_FOUND',
      'message', 'Registration not found.');
  end if;
  if v_reg.status = 'confirmed' then
    return jsonb_build_object('ok', false, 'code', 'ALREADY_CONFIRMED',
      'message', 'Already confirmed.');
  end if;

  update registrations
  set status = 'confirmed', approved_by = p_admin_id, approved_at = now()
  where id = p_reg_id;

  insert into audit_log (admin_id, admin_name, action, detail)
  values (p_admin_id, p_admin_name, 'APPROVE_WAITING',
    jsonb_build_object('reg_id', p_reg_id, 'roll_no', v_reg.roll_no, 'name', v_reg.name));

  return jsonb_build_object('ok', true);
end;
$$;

-- ── R5: mark_attended ───────────────────────────────────────
create or replace function mark_attended(
  p_token      text,
  p_admin_id   text,
  p_admin_name text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_reg       registrations%rowtype;
  v_rows      int;
begin
  -- Fetch by token first (to give meaningful error codes)
  select * into v_reg from registrations where pass_token = p_token;

  if not found then
    return jsonb_build_object('ok', false, 'code', 'INVALID_QR',
      'message', 'QR code not recognised.');
  end if;

  if v_reg.status = 'waiting' then
    return jsonb_build_object('ok', false, 'code', 'NOT_CONFIRMED',
      'message', 'This pass is on the waiting list and has not been confirmed.',
      'name',    v_reg.name, 'roll_no', v_reg.roll_no, 'branch', v_reg.branch);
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
      'branch',      v_reg.branch
    );
  end if;

  -- Atomic mark (R5)
  update registrations
  set attended_at = now(), attended_by = p_admin_id
  where pass_token = p_token
    and status = 'confirmed'
    and attended_at is null;

  get diagnostics v_rows = row_count;

  if v_rows = 0 then
    -- Another concurrent scan won the race; re-fetch to get updated data
    select * into v_reg from registrations where pass_token = p_token;
    return jsonb_build_object(
      'ok',          false,
      'code',        'ALREADY_ENTERED',
      'message',     'Already entered (concurrent scan).',
      'attended_at', v_reg.attended_at,
      'attended_by', v_reg.attended_by,
      'name',        v_reg.name,
      'roll_no',     v_reg.roll_no,
      'branch',      v_reg.branch
    );
  end if;

  insert into audit_log (admin_id, admin_name, action, detail)
  values (p_admin_id, p_admin_name, 'MARK_ATTENDED',
    jsonb_build_object('token', left(p_token,8)||'…',
      'roll_no', v_reg.roll_no, 'name', v_reg.name));

  return jsonb_build_object(
    'ok',      true,
    'name',    v_reg.name,
    'roll_no', v_reg.roll_no,
    'branch',  v_reg.branch
  );
end;
$$;

-- ── lookup_pass: status polling ─────────────────────────────
create or replace function lookup_pass(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_reg registrations%rowtype;
begin
  select * into v_reg from registrations where pass_token = p_token;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'NOT_FOUND');
  end if;
  return jsonb_build_object(
    'ok',      true,
    'status',  v_reg.status,
    'name',    v_reg.name,
    'roll_no', v_reg.roll_no,
    'branch',  v_reg.branch
  );
end;
$$;

-- ── set_pass_limit ───────────────────────────────────────────
create or replace function set_pass_limit(
  p_event_id   bigint,
  p_limit      int,
  p_admin_id   text,
  p_admin_name text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_old int;
begin
  select pass_limit into v_old from events where id = p_event_id;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', 'Event not found.');
  end if;
  if p_limit < v_old then
    return jsonb_build_object('ok', false, 'code', 'LIMIT_DECREASE',
      'message', 'Limit can only be increased, not decreased.');
  end if;
  update events set pass_limit = p_limit where id = p_event_id;
  insert into audit_log (admin_id, admin_name, action, detail)
  values (p_admin_id, p_admin_name, 'SET_PASS_LIMIT',
    jsonb_build_object('old', v_old, 'new', p_limit, 'event_id', p_event_id));
  return jsonb_build_object('ok', true, 'limit', p_limit);
end;
$$;

-- ── reset_pass: admin deletes a registration so student can re-register ──────
create or replace function reset_pass(
  p_roll_no    text,
  p_event_id   bigint,
  p_admin_id   text,
  p_admin_name text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_roll text;
  v_reg  registrations%rowtype;
begin
  v_roll := normalize_roll(p_roll_no);
  select * into v_reg from registrations
  where event_id = p_event_id and roll_no = v_roll;

  if not found then
    return jsonb_build_object('ok', false, 'code', 'NOT_FOUND',
      'message', 'No registration found for this roll number.');
  end if;

  delete from registrations where id = v_reg.id;

  -- Also clear any recover_attempts so the student can try again cleanly
  delete from recover_attempts where roll_no = v_roll and event_id = p_event_id;

  insert into audit_log (admin_id, admin_name, action, detail)
  values (p_admin_id, p_admin_name, 'RESET_PASS',
    jsonb_build_object('roll_no', v_roll, 'name', v_reg.name, 'event_id', p_event_id));

  return jsonb_build_object('ok', true);
end;
$$;
