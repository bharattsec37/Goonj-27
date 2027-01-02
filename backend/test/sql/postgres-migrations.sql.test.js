/**
 * backend/test/sql/postgres-migrations.sql.test.js
 *
 * REAL POSTGRESQL MIGRATION, IDEMPOTENCY, PRIVILEGE, RLS, IMPORT SESSION,
 * PARALLEL PUBLISH & 600-CONCURRENCY SUITE.
 * Runs against a real PostgreSQL 16 instance (in GitHub Actions CI service container
 * or locally against a Docker postgres:16-alpine container when PG_TEST_URL is set
 * and ALLOW_DESTRUCTIVE_TESTS=yes). Never touches production or user Supabase databases.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const { Pool } = pg;
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const migrationsDir = path.resolve(__dirname, '..', '..', 'db', 'migrations');
const verifySqlPath = path.resolve(__dirname, '..', '..', '..', 'docs', 'verify.sql');

const MIGRATION_FILES = [
  '001_init.sql',
  '002_security_and_storage.sql',
  '003_hardening_and_features.sql',
  '004_table_grants.sql',
  '005_branch_student_data.sql',
  '006_photo_frames.sql',
  '007_event_photo_drive.sql',
  '008_site_content.sql',
  '009_schema_status_and_import_sessions.sql',
];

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

describeSql(
  'Real PostgreSQL Migrations 001-009 (Run Twice), Single-Privilege schema_status, import_sessions, Parallel Publish & 600-Concurrency',
  () => {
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
        create table if not exists storage.objects (
          id uuid primary key default extensions.gen_random_uuid(),
          bucket_id text references storage.buckets(id),
          name text
        );
        alter table storage.objects enable row level security;

        grant usage on schema public to anon, authenticated, service_role;
        alter default privileges in schema public grant truncate on tables to anon, authenticated;
      `);

      // PASS 1: Apply migrations 001-009 in exact numerical order on a fresh database
      for (const file of MIGRATION_FILES) {
        const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
        await pool.query(sql);
      }

      // PASS 2 (Task A.7): Re-apply migrations 001-009 a SECOND time on the already-migrated database
      for (const file of MIGRATION_FILES) {
        const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
        await pool.query(sql);
      }
    });

    afterAll(async () => {
      await pool?.end();
    });

    it('keeps every SQL file pure ASCII and UTF-8 without BOM', () => {
      const allSqlPaths = [
        ...MIGRATION_FILES.map((f) => path.join(migrationsDir, f)),
        verifySqlPath,
      ];
      for (const fullPath of allSqlPaths) {
        const buf = fs.readFileSync(fullPath);
        const hasBom = buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf;
        expect(hasBom, `${path.basename(fullPath)} has no UTF-8 BOM`).toBe(false);
        for (let i = 0; i < buf.length; i += 1) {
          const b = buf[i];
          const isAscii = b === 0x09 || b === 0x0a || b === 0x0d || (b >= 0x20 && b <= 0x7e);
          if (!isAscii) {
            throw new Error(
              `${path.basename(fullPath)} has non-ASCII byte 0x${b.toString(16)} at offset ${i}`,
            );
          }
        }
      }
    });

    it('is 100% idempotent after running 001-009 twice (still 1 seed event, 6 seed branches, schema_ok = true)', async () => {
      const { rows: evRows } = await pool.query('select count(*)::int as cnt from public.events');
      expect(evRows[0].cnt).toBe(1);

      const { rows: brRows } = await pool.query('select count(*)::int as cnt from public.branches');
      expect(brRows[0].cnt).toBe(6);

      const status = (await pool.query('select public.schema_status() as r')).rows[0].r;
      expect(status.ok).toBe(true);
      expect(status.schema_ok).toBe(true);
      expect(status.missing).toEqual([]);
      expect(status.migrations).toHaveLength(9);
      for (const m of status.migrations) {
        expect(m.ok, `migration ${m.id} ok`).toBe(true);
        expect(m.missing, `migration ${m.id} missing detail`).toEqual([]);
      }
    });

    it('detects single missing table privileges in schema_status() (proves privileges are checked one-by-one, never comma lists)', async () => {
      // Revoke ONLY DELETE on public.settings from service_role while keeping SELECT, INSERT, UPDATE.
      // A broken comma-list has_table_privilege(..., 'SELECT, INSERT, UPDATE, DELETE') would return TRUE;
      // single-privilege checking MUST catch it and report 004 missing!
      await pool.query('revoke delete on table public.settings from service_role');
      try {
        const broken = (await pool.query('select public.schema_status() as r')).rows[0].r;
        expect(broken.schema_ok).toBe(false);
        expect(broken.missing).toContain('004');
        const m004 = broken.migrations.find((m) => m.id === '004');
        expect(m004.ok).toBe(false);
        expect(m004.missing).toContain('grant:service_role:settings:DELETE');
      } finally {
        await pool.query('grant delete on table public.settings to service_role');
      }

      const restored = (await pool.query('select public.schema_status() as r')).rows[0].r;
      expect(restored.schema_ok).toBe(true);
    });

    it('locks all 21 application functions in public from anon/authenticated while allowing service_role and pinning search_path', async () => {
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

      expect(rows.length).toBe(21);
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

    it('enables RLS with zero policies on all 15 tables, locks table privileges one-by-one to service_role, configures buckets, and passes prod_readiness_audit()', async () => {
      const { rows: tables } = await pool.query(`
        select t.tablename, t.rowsecurity, count(p.policyname)::int as policies
        from pg_tables t
        left join pg_policies p on p.schemaname = t.schemaname and p.tablename = t.tablename
        where t.schemaname = 'public'
        group by t.tablename, t.rowsecurity;
      `);
      expect(tables.length).toBe(15);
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
          (
            has_table_privilege('anon', c.oid, 'SELECT') or
            has_table_privilege('anon', c.oid, 'INSERT') or
            has_table_privilege('anon', c.oid, 'UPDATE') or
            has_table_privilege('anon', c.oid, 'DELETE') or
            has_table_privilege('anon', c.oid, 'TRUNCATE') or
            has_table_privilege('anon', c.oid, 'REFERENCES') or
            has_table_privilege('anon', c.oid, 'TRIGGER')
          ) as anon_has_any,
          (
            has_table_privilege('authenticated', c.oid, 'SELECT') or
            has_table_privilege('authenticated', c.oid, 'INSERT') or
            has_table_privilege('authenticated', c.oid, 'UPDATE') or
            has_table_privilege('authenticated', c.oid, 'DELETE') or
            has_table_privilege('authenticated', c.oid, 'TRUNCATE') or
            has_table_privilege('authenticated', c.oid, 'REFERENCES') or
            has_table_privilege('authenticated', c.oid, 'TRIGGER')
          ) as auth_has_any
        from pg_class c
        join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relkind = 'r'
        order by c.relname;
      `);
      expect(grants.length).toBe(15);
      for (const g of grants) {
        expect(g.service_role_has_crud, `${g.table_name} service_role CRUD`).toBe(true);
        expect(g.anon_has_any, `${g.table_name} anon privileges`).toBe(false);
        expect(g.auth_has_any, `${g.table_name} authenticated privileges`).toBe(false);
      }

      const audit = (await pool.query('select public.prod_readiness_audit() as r')).rows[0].r;
      expect(audit.ok).toBe(true);
      expect(audit.schema.schema_ok).toBe(true);
      expect(audit.rls_tables).toHaveLength(15);
      expect(audit.storage_write_policies).toEqual([]);
      expect(audit.function_grants).toHaveLength(21);
      expect(audit.table_grants).toHaveLength(15);
      expect(audit.buckets).toHaveLength(2);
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
        return pool.query('select public.register_student($1, $2, $3, $4) as res', [
          1,
          `Student ${n}`,
          'Computer Science',
          roll,
        ]);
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

    it('enforces import_sessions safety (legacy replace rejected, unknown import_id refused, failed last batch refused, 1,200 rows in 3 batches finalized, double finalize is no-op, registered roll_master kept + recover_pass works, single MARK_ATTENDED audit row)', async () => {
      const { rows: brRows } = await pool.query(
        "select id, name from public.branches where name in ('Computer Science', 'Mechanical') order by name",
      );
      const csId = brRows.find((b) => b.name === 'Computer Science').id;
      const mechId = brRows.find((b) => b.name === 'Mechanical').id;
      await pool.query('update public.branches set active = true where id in ($1, $2)', [
        csId,
        mechId,
      ]);

      // 0. Legacy single-call 'replace' mode is REMOVED (Task A.2)
      const legacyReplace = (
        await pool.query(
          'select public.import_branch_rolls($1, $2, $3, $4::jsonb, $5, $6, $7) as r',
          [
            1,
            csId,
            'replace',
            JSON.stringify([{ roll_no: 'CS9999', name: 'Legacy Replace Student' }]),
            false,
            'SUPER01',
            'Super Admin',
          ],
        )
      ).rows[0].r;
      expect(legacyReplace.ok).toBe(false);
      expect(legacyReplace.code).toBe('VALIDATION_ERROR');

      // 1. Merge import into CS: 3 valid (including 21E045) + 1 scientific notation invalid (1.23E+11)
      const imp1 = (
        await pool.query(
          'select public.import_branch_rolls($1, $2, $3, $4::jsonb, $5, $6, $7) as r',
          [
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
          ],
        )
      ).rows[0].r;

      expect(imp1.ok).toBe(true);
      expect(imp1.added).toBe(3);
      expect(imp1.invalid).toHaveLength(1);

      // 2. Cross-branch conflict + ROLL_BRANCH_MISMATCH
      const impConflict = (
        await pool.query(
          'select public.import_branch_rolls($1, $2, $3, $4::jsonb, $5, $6, $7) as r',
          [
            1,
            mechId,
            'merge',
            JSON.stringify([{ roll_no: 'CS7001', name: 'SQL Student One' }]),
            false,
            'ADMIN01',
            'Regular Admin',
          ],
        )
      ).rows[0].r;
      expect(impConflict.conflicts).toHaveLength(1);
      expect(impConflict.conflicts[0].roll_no).toBe('CS7001');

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

      // 3. Register CS7001, approve if waiting, mark_attended -> single MARK_ATTENDED audit row
      const regOk = (
        await pool.query('select public.register_student($1, $2, $3, $4) as r', [
          1,
          'SQL Student One',
          'Computer Science',
          'CS7001',
        ])
      ).rows[0].r;
      expect(regOk.ok).toBe(true);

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

      const attended1 = (
        await pool.query('select public.mark_attended($1, $2, $3) as r', [
          regOk.pass_token,
          'ADMIN01',
          'Gate Admin',
        ])
      ).rows[0].r;
      expect(attended1.ok).toBe(true);
      expect(attended1.year).toBe('TE');
      expect(attended1.section).toBe('A');

      // Repeat mark_attended returns ALREADY_ENTERED and writes ZERO extra audit rows
      const attended2 = (
        await pool.query('select public.mark_attended($1, $2, $3) as r', [
          regOk.pass_token,
          'ADMIN01',
          'Gate Admin',
        ])
      ).rows[0].r;
      expect(attended2.ok).toBe(false);
      expect(attended2.code).toBe('ALREADY_ENTERED');

      const { rows: auditAttendRows } = await pool.query(
        "select count(*)::int as cnt from public.audit_log where action = 'MARK_ATTENDED' and detail->>'roll_no' = 'CS7001'",
      );
      expect(auditAttendRows[0].cnt).toBe(1);

      // 4. Task A.1 Test (a): Unknown import_id -> finalize REFUSES and wipes NOTHING!
      const countBeforeUnknown = (
        await pool.query(
          'select count(*)::int as cnt from public.roll_master where event_id = 1 and branch_id = $1',
          [csId],
        )
      ).rows[0].cnt;
      expect(countBeforeUnknown).toBeGreaterThan(500);

      const unknownFinalize = (
        await pool.query('select public.finalize_branch_import($1, $2, $3, $4, $5) as r', [
          1,
          csId,
          'imp_unknown_session_999',
          'SUPER01',
          'Super Admin',
        ])
      ).rows[0].r;
      expect(unknownFinalize.ok).toBe(false);
      expect(unknownFinalize.reason).toBe('IMPORT_SESSION_NOT_FOUND');

      const countAfterUnknown = (
        await pool.query(
          'select count(*)::int as cnt from public.roll_master where event_id = 1 and branch_id = $1',
          [csId],
        )
      ).rows[0].cnt;
      expect(countAfterUnknown).toBe(countBeforeUnknown);

      // 5. Task A.1 Test (b) & (d): 1,200 rows in 3 batches (500 + 500 + 200), simulating FAILED LAST BATCH first!
      const sessionId = 'imp_sql_1200_3batches';
      const rows1200 = Array.from({ length: 1200 }, (_, idx) => ({
        roll_no: `CSB${String(idx + 1).padStart(4, '0')}`,
        name: `Batch Student ${idx + 1}`,
        year: 'SE',
        section: 'A',
      }));

      // Send batch 1 (500) and batch 2 (500) with expected_rows = 1200; withhold batch 3 (200)
      for (const [start, size] of [
        [0, 500],
        [500, 500],
      ]) {
        const bRes = (
          await pool.query(
            'select public.import_branch_rolls($1, $2, $3, $4::jsonb, $5, $6, $7) as r',
            [
              1,
              csId,
              `replace_batch:${sessionId}:1200`,
              JSON.stringify(rows1200.slice(start, start + size)),
              false,
              'SUPER01',
              'Super Admin',
            ],
          )
        ).rows[0].r;
        expect(bRes.ok).toBe(true);
      }

      // Premature finalize after failed 3rd batch -> REFUSES (1000 tagged != 1200 expected) and preserves existing CS7002!
      const prematureFin = (
        await pool.query('select public.finalize_branch_import($1, $2, $3, $4, $5) as r', [
          1,
          csId,
          sessionId,
          'SUPER01',
          'Super Admin',
        ])
      ).rows[0].r;
      expect(prematureFin.ok).toBe(false);
      expect(prematureFin.reason).toBe('IMPORT_SESSION_INCOMPLETE');
      expect(prematureFin.rows_tagged).toBe(1000);
      expect(prematureFin.expected_rows).toBe(1200);

      const cs7002StillThere = await pool.query(
        "select 1 from public.roll_master where event_id = 1 and roll_no = 'CS7002'",
      );
      expect(cs7002StillThere.rowCount).toBe(1);

      // Now send batch 3 (last 200 rows) -> total tagged reaches 1,200 -> finalize SUCCEEDS!
      const batch3Res = (
        await pool.query(
          'select public.import_branch_rolls($1, $2, $3, $4::jsonb, $5, $6, $7) as r',
          [
            1,
            csId,
            `replace_batch:${sessionId}:1200`,
            JSON.stringify(rows1200.slice(1000, 1200)),
            false,
            'SUPER01',
            'Super Admin',
          ],
        )
      ).rows[0].r;
      expect(batch3Res.ok).toBe(true);
      expect(batch3Res.rows_tagged).toBe(1200);

      const finalized1 = (
        await pool.query('select public.finalize_branch_import($1, $2, $3, $4, $5) as r', [
          1,
          csId,
          sessionId,
          'SUPER01',
          'Super Admin',
        ])
      ).rows[0].r;
      expect(finalized1.ok).toBe(true);
      expect(finalized1.already_finalized).toBe(false);
      // Unregistered CS7002 & 21E045 removed; 600 TEST* + CS7001 = 601 registered rows kept!
      expect(finalized1.removed).toBe(2);
      expect(finalized1.kept_registered).toBe(601);

      // Task A.1 Test (e): Registered student CS7001 roll_master row kept & recover_pass STILL works!
      const recoverStillWorks = (
        await pool.query('select public.recover_pass($1, $2, $3) as r', [
          'CS7001',
          'SQL Student One',
          1,
        ])
      ).rows[0].r;
      expect(recoverStillWorks.ok).toBe(true);
      expect(recoverStillWorks.pass_token).toBe(regOk.pass_token);

      // Task A.1 Test (c): Double finalize does NOTHING (even after a new row with import_id = null is merged!)
      await pool.query(
        'select public.import_branch_rolls($1, $2, $3, $4::jsonb, $5, $6, $7) as r',
        [
          1,
          csId,
          'merge',
          JSON.stringify([{ roll_no: 'CSPOSTFIN', name: 'Added After Finalize' }]),
          false,
          'ADMIN01',
          'Regular Admin',
        ],
      );

      const finalized2 = (
        await pool.query('select public.finalize_branch_import($1, $2, $3, $4, $5) as r', [
          1,
          csId,
          sessionId,
          'SUPER01',
          'Super Admin',
        ])
      ).rows[0].r;
      expect(finalized2.ok).toBe(true);
      expect(finalized2.already_finalized).toBe(true);
      expect(finalized2.removed).toBe(0);

      const postFinStillExists = await pool.query(
        "select 1 from public.roll_master where event_id = 1 and roll_no = 'CSPOSTFIN'",
      );
      expect(postFinStillExists.rowCount).toBe(1);

      const { rows: finAuditRows } = await pool.query(
        "select count(*)::int as cnt from public.audit_log where action = 'FINALIZE_BRANCH_REPLACE' and detail->>'import_id' = $1",
        [sessionId],
      );
      expect(finAuditRows[0].cnt).toBe(1);

      // Verify get_branch_stats totals == get_admin_dashboard counters
      const dash = (await pool.query('select public.get_admin_dashboard() as r')).rows[0].r;
      const stats = (await pool.query('select public.get_branch_stats($1) as r', [1])).rows[0].r;
      expect(dash.ok).toBe(true);
      expect(stats.totals.registered).toBe(dash.counters.registered);
      expect(stats.totals.confirmed).toBe(dash.counters.confirmed);
      expect(stats.totals.waiting).toBe(dash.counters.waiting);
      expect(stats.totals.attended).toBe(dash.counters.attended);
    });

    it('serializes 2 parallel publish_site_content calls without version collision (Task A.6) and retains latest 20 revisions', async () => {
      // Fire 2 parallel publishes simultaneously across distinct pooled connections
      const [p1, p2] = await Promise.all([
        pool.query('select public.publish_site_content($1, $2::jsonb, $3, $4, $5) as r', [
          1,
          JSON.stringify({ hero: { title: 'Parallel A' } }),
          'ADMIN01',
          'Admin One',
          'PUBLISH_SITE_CONTENT',
        ]),
        pool.query('select public.publish_site_content($1, $2::jsonb, $3, $4, $5) as r', [
          1,
          JSON.stringify({ hero: { title: 'Parallel B' } }),
          'SUPER01',
          'Super Admin',
          'PUBLISH_SITE_CONTENT',
        ]),
      ]);

      expect(p1.rows[0].r.ok).toBe(true);
      expect(p2.rows[0].r.ok).toBe(true);
      const versions = [p1.rows[0].r.version, p2.rows[0].r.version].sort((a, b) => a - b);
      expect(versions).toEqual([1, 2]);

      // Publish 22 more times (up to version 24) and verify latest 20 retention
      for (let i = 3; i <= 24; i += 1) {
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
  },
);
