/**
 * backend/test/sql/postgres-migrations.sql.test.js
 *
 * REAL POSTGRESQL MIGRATION, PRIVILEGE, RLS & 600-CONCURRENCY SUITE.
 * Runs against a real PostgreSQL 16 instance (in GitHub Actions CI service container
 * or locally whenever PG_TEST_URL is provided and ALLOW_DESTRUCTIVE_TESTS=yes).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const { Pool } = pg;
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const migrationsDir = path.resolve(__dirname, '..', '..', 'db', 'migrations');

const PG_URL = process.env.PG_TEST_URL;
const IN_CI = process.env.CI === 'true';

if (IN_CI && !PG_URL) {
  throw new Error('CI requires PG_TEST_URL for real Postgres migration and concurrency tests.');
}

const describeSql = PG_URL ? describe : describe.skip;

if (!PG_URL) {
  console.warn(
    '[test:sql] NOT RUN locally: PG_TEST_URL is not set (no local Postgres daemon). ' +
      'This suite runs automatically in GitHub Actions against postgres:16-alpine.',
  );
}

describeSql('Real PostgreSQL Migrations 001–009, Function Lockdown, RLS & 600-Parallel Concurrency', () => {
  let pool;

  beforeAll(async () => {
    if (process.env.ALLOW_DESTRUCTIVE_TESTS !== 'yes') {
      throw new Error('Set ALLOW_DESTRUCTIVE_TESTS=yes to run SQL migration tests.');
    }

    pool = new Pool({ connectionString: PG_URL, max: 30 });

    // Emulate Supabase roles, extensions schema, and storage.buckets table on vanilla Postgres 16
    await pool.query(`
      do $$
      begin
        if not exists (select 1 from pg_roles where rolname = 'anon') then
          create role anon nologin;
        end if;
        if not exists (select 1 from pg_roles where rolname = 'authenticated') then
          create role authenticated nologin;
        end if;
        if not exists (select 1 from pg_roles where rolname = 'service_role') then
          create role service_role nologin bypassrls;
        end if;
      end
      $$;

      create schema if not exists extensions;
      create extension if not exists "pgcrypto" with schema extensions;

      create schema if not exists storage;
      create table if not exists storage.buckets (
        id text primary key,
        name text not null,
        public boolean not null default false,
        file_size_limit bigint,
        allowed_mime_types text[]
      );

      grant usage on schema public to anon, authenticated, service_role;
      -- Simulate the restricted initial state observed on Supabase before 004_table_grants.sql:
      -- anon/authenticated have TRUNCATE, and service_role lacks SELECT/INSERT/UPDATE/DELETE
      -- until 004_table_grants.sql revokes and grants properly.
      alter default privileges in schema public grant truncate on tables to anon, authenticated;
    `);

    for (const file of [
      '001_init.sql',
      '002_security_and_storage.sql',
      '003_hardening_and_features.sql',
      '004_table_grants.sql',
      '005_branch_student_data.sql',
      '006_photo_frames.sql',
      '007_event_photo_drive.sql',
      '008_site_content.sql',
      '009_schema_status_and_import_sessions.sql',
    ]) {
      const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
      await pool.query(sql);
    }
  });

  afterAll(async () => {
    await pool?.end();
  });

  it('locks every application function in public from anon/authenticated while allowing service_role and pinning search_path', async () => {
    const { rows } = await pool.query(`
      select
        p.proname,
        p.oid::regprocedure::text as sig,
        p.prosecdef,
        has_function_privilege('anon', p.oid, 'EXECUTE') as anon_exec,
        has_function_privilege('authenticated', p.oid, 'EXECUTE') as auth_exec,
        has_function_privilege('service_role', p.oid, 'EXECUTE') as svc_exec,
        p.proconfig
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public'
        and p.prokind = 'f'
        and p.proname <> 'rls_auto_enable'
      order by 1;
    `);

    expect(rows.length).toBeGreaterThanOrEqual(20);
    for (const fn of rows) {
      expect(fn.anon_exec, `${fn.sig} anon_exec`).toBe(false);
      expect(fn.auth_exec, `${fn.sig} auth_exec`).toBe(false);
      expect(fn.svc_exec, `${fn.sig} svc_exec`).toBe(true);
      expect(fn.prosecdef, `${fn.sig} security definer`).toBe(true);
      expect(
        (fn.proconfig ?? []).some((c) => c.startsWith('search_path=')),
        `${fn.sig} explicit search_path`,
      ).toBe(true);
    }
  });

  it('enables RLS with zero policies, locks table privileges to service_role (004–008), and configures gallery + frames buckets', async () => {
    const { rows: tables } = await pool.query(`
      select t.tablename, t.rowsecurity, count(p.policyname)::int as policies
      from pg_tables t
      left join pg_policies p on p.schemaname = t.schemaname and p.tablename = t.tablename
      where t.schemaname = 'public'
      group by t.tablename, t.rowsecurity;
    `);
    expect(tables.length).toBe(14);
    for (const tbl of tables) {
      expect(tbl.rowsecurity, `${tbl.tablename} RLS`).toBe(true);
      expect(tbl.policies, `${tbl.tablename} policy count`).toBe(0);
    }

    const { rows: grants } = await pool.query(`
      select
        c.relname as table_name,
        (
          has_table_privilege('service_role', c.oid, 'SELECT') and
          has_table_privilege('service_role', c.oid, 'INSERT') and
          has_table_privilege('service_role', c.oid, 'UPDATE') and
          has_table_privilege('service_role', c.oid, 'DELETE')
        ) as service_role_has_crud,
        has_table_privilege(
          'anon',
          c.oid,
          'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER'
        ) as anon_has_any,
        has_table_privilege(
          'authenticated',
          c.oid,
          'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER'
        ) as auth_has_any
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind = 'r'
      order by c.relname;
    `);
    expect(grants.length).toBe(14);
    for (const g of grants) {
      expect(g.service_role_has_crud, `${g.table_name} service_role CRUD`).toBe(true);
      expect(g.anon_has_any, `${g.table_name} anon privileges`).toBe(false);
      expect(g.auth_has_any, `${g.table_name} authenticated privileges`).toBe(false);
    }

    const { rows: buckets } = await pool.query(
      "select id, public, file_size_limit::int, allowed_mime_types from storage.buckets where id in ('gallery', 'frames') order by id",
    );
    expect(buckets).toHaveLength(2);
    expect(buckets[0]).toMatchObject({ id: 'frames', public: true, file_size_limit: 524288 });
    expect(buckets[1]).toMatchObject({ id: 'gallery', public: true, file_size_limit: 262144 });
  });

  it('handles 600 parallel register_student calls with pass_limit=500 -> exactly 500 confirmed, 100 waiting, 0 duplicates', async () => {
    await pool.query(`
      update public.branches set active = true where name = 'Computer Science';
      update public.events set pass_limit = 500, registration_open = true where id = 1;
      insert into public.roll_master (event_id, roll_no, name, branch_id)
      select 1, 'TEST' || lpad(n::text, 4, '0'), 'Student ' || n,
             (select id from public.branches where name = 'Computer Science')
      from generate_series(1, 600) as n
      on conflict do nothing;
    `);

    const calls = Array.from({ length: 600 }, (_, idx) => {
      const n = idx + 1;
      const roll = `TEST${String(n).padStart(4, '0')}`;
      return pool.query(
        'select public.register_student($1, $2, $3, $4) as res',
        [1, `Student ${n}`, 'Computer Science', roll],
      );
    });

    const settled = await Promise.all(calls);
    let confirmed = 0;
    let waiting = 0;
    const tokens = new Set();

    for (const r of settled) {
      const payload = r.rows[0].res;
      expect(payload.ok).toBe(true);
      expect(tokens.has(payload.pass_token)).toBe(false);
      tokens.add(payload.pass_token);
      if (payload.status === 'confirmed') confirmed += 1;
      else if (payload.status === 'waiting') waiting += 1;
    }

    expect(confirmed).toBe(500);
    expect(waiting).toBe(100);
    expect(tokens.size).toBe(600);
  });

  it('enforces import_branch_rolls semantics (conflicts, replace preserving passes, scientific notation), ROLL_BRANCH_MISMATCH, get_branch_stats ground truth, and 20-revision site_content cap', async () => {
    const { rows: brRows } = await pool.query(
      "select id, name from public.branches where name in ('Computer Science', 'Mechanical') order by name",
    );
    const csId = brRows.find((b) => b.name === 'Computer Science').id;
    const mechId = brRows.find((b) => b.name === 'Mechanical').id;
    await pool.query('update public.branches set active = true where id in ($1, $2)', [
      csId,
      mechId,
    ]);

    // 1. Import into CS: 3 valid (including 21E045!) + 1 Excel scientific notation invalid (1.23E+11)
    const imp1 = (
      await pool.query('select public.import_branch_rolls($1, $2, $3, $4::jsonb, $5, $6, $7) as r', [
        1,
        csId,
        'merge',
        JSON.stringify([
          { roll_no: 'CS7001', name: 'SQL Student One', year: 'TE', section: 'A' },
          { roll_no: 'CS7002', name: 'SQL Student Two', year: 'BE', section: 'B' },
          { roll_no: '21E045', name: 'SQL Alphanumeric E Roll', year: 'BE', section: 'A' },
          { roll_no: '1.23E+11', name: 'Bad Excel Number' },
        ]),
        false,
        'SUPER01',
        'Super Admin',
      ])
    ).rows[0].r;

    expect(imp1.ok).toBe(true);
    expect(imp1.added).toBe(3);
    expect(imp1.invalid).toHaveLength(1);

    // 2. Attempting to import CS7001 under Mechanical without force_move produces a CONFLICT
    const impConflict = (
      await pool.query('select public.import_branch_rolls($1, $2, $3, $4::jsonb, $5, $6, $7) as r', [
        1,
        mechId,
        'merge',
        JSON.stringify([{ roll_no: 'CS7001', name: 'SQL Student One' }]),
        false,
        'ADMIN01',
        'Regular Admin',
      ])
    ).rows[0].r;
    expect(impConflict.conflicts).toHaveLength(1);
    expect(impConflict.conflicts[0].roll_no).toBe('CS7001');

    // 3. ROLL_BRANCH_MISMATCH when student tries Mechanical for CS7001
    const mismatch = (
      await pool.query('select public.register_student($1, $2, $3, $4) as r', [
        1,
        'SQL Student One',
        'Mechanical',
        'CS7001',
      ])
    ).rows[0].r;
    expect(mismatch.ok).toBe(false);
    expect(mismatch.code).toBe('ROLL_BRANCH_MISMATCH');

    // 4. Register under Computer Science succeeds and mark_attended returns year + section
    const regOk = (
      await pool.query('select public.register_student($1, $2, $3, $4) as r', [
        1,
        'SQL Student One',
        'Computer Science',
        'CS7001',
      ])
    ).rows[0].r;
    expect(regOk.ok).toBe(true);

    // Even if waiting (because 500 confirmed were filled in previous test), approve and mark attended
    if (regOk.status === 'waiting') {
      const { rows: regIdRows } = await pool.query(
        'select id from public.registrations where pass_token = $1',
        [regOk.pass_token],
      );
      await pool.query('select public.approve_waiting($1, $2, $3)', [
        regIdRows[0].id,
        'SUPER01',
        'Super Admin',
      ]);
    }
    const attended = (
      await pool.query('select public.mark_attended($1, $2, $3) as r', [
        regOk.pass_token,
        'ADMIN01',
        'Gate Admin',
      ])
    ).rows[0].r;
    expect(attended.ok).toBe(true);
    expect(attended.year).toBe('TE');
    expect(attended.section).toBe('A');

    // Bug 4: mark_attended writes EXACTLY ONE MARK_ATTENDED audit row
    const { rows: auditAttendRows } = await pool.query(
      "select count(*)::int as cnt from public.audit_log where action = 'MARK_ATTENDED' and detail->>'roll_no' = 'CS7001'",
    );
    expect(auditAttendRows[0].cnt).toBe(1);

    // 5. Session-finalized replace mode on CS removes unregistered old rows, KEEPS registered CS7001 in roll_master so recover_pass still works!
    await pool.query('select public.import_branch_rolls($1, $2, $3, $4::jsonb, $5, $6, $7) as r', [
      1,
      csId,
      'replace_batch:imp_sql_session_01',
      JSON.stringify([{ roll_no: 'CS7999', name: 'New Master Roll' }]),
      false,
      'SUPER01',
      'Super Admin',
    ]);
    const finalized = (
      await pool.query('select public.finalize_branch_import($1, $2, $3, $4, $5) as r', [
        1,
        csId,
        'imp_sql_session_01',
        'SUPER01',
        'Super Admin',
      ])
    ).rows[0].r;
    expect(finalized.ok).toBe(true);
    expect(finalized.kept_registered).toBeGreaterThanOrEqual(1);

    const recoverStillWorks = (
      await pool.query('select public.recover_pass($1, $2, $3) as r', [
        'CS7001',
        'SQL Student One',
        1,
      ])
    ).rows[0].r;
    expect(recoverStillWorks.ok).toBe(true);
    expect(recoverStillWorks.pass_token).toBe(regOk.pass_token);

    // 5b. schema_status() reports schema_ok = true and get_admin_dashboard() matches get_branch_stats()
    const schemaStatus = (await pool.query('select public.schema_status() as r')).rows[0].r;
    expect(schemaStatus.schema_ok).toBe(true);
    const dash = (await pool.query('select public.get_admin_dashboard() as r')).rows[0].r;
    expect(dash.ok).toBe(true);

    // 6. get_branch_stats totals match direct ground-truth SQL counts
    const stats = (await pool.query('select public.get_branch_stats($1) as r', [1])).rows[0].r;
    const { rows: gtReg } = await pool.query(
      `select
         count(*)::int as registered,
         count(*) filter (where status = 'confirmed')::int as confirmed,
         count(*) filter (where status = 'waiting')::int as waiting,
         count(*) filter (where attended_at is not null)::int as attended
       from public.registrations where event_id = 1`,
    );
    const { rows: gtRm } = await pool.query(
      'select count(*)::int as in_master from public.roll_master where event_id = 1',
    );
    expect(stats.totals.in_master).toBe(gtRm[0].in_master);
    expect(stats.totals.registered).toBe(gtReg[0].registered);
    expect(stats.totals.confirmed).toBe(gtReg[0].confirmed);
    expect(stats.totals.waiting).toBe(gtReg[0].waiting);
    expect(stats.totals.attended).toBe(gtReg[0].attended);

    // 7. publish_site_content retains at most 20 revisions
    for (let i = 1; i <= 24; i += 1) {
      await pool.query('select public.publish_site_content($1, $2::jsonb, $3, $4, $5)', [
        1,
        JSON.stringify({ hero: { title: `SQL Rev ${i}` } }),
        'SUPER01',
        'Super Admin',
        'PUBLISH_SITE_CONTENT',
      ]);
    }
    const { rows: revCount } = await pool.query(
      'select count(*)::int as cnt, min(version)::int as min_v, max(version)::int as max_v from public.site_content_revisions where event_id = 1',
    );
    expect(revCount[0].cnt).toBe(20);
    expect(revCount[0].min_v).toBe(5);
    expect(revCount[0].max_v).toBe(24);
  });
});
