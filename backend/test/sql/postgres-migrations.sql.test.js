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

describeSql('Real PostgreSQL Migrations 001–003, Function Lockdown, RLS & 600-Parallel Concurrency', () => {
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
      grant all on all tables in schema public to service_role;
      alter default privileges in schema public grant all on tables to service_role;
    `);

    for (const file of [
      '001_init.sql',
      '002_security_and_storage.sql',
      '003_hardening_and_features.sql',
    ]) {
      const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
      await pool.query(sql);
    }

    await pool.query('grant all on all tables in schema public to service_role;');
    await pool.query('grant usage, select on all sequences in schema public to service_role;');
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

    expect(rows.length).toBeGreaterThanOrEqual(12);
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

  it('enables RLS with zero policies on every public table and configures the gallery bucket', async () => {
    const { rows: tables } = await pool.query(`
      select t.tablename, t.rowsecurity, count(p.policyname)::int as policies
      from pg_tables t
      left join pg_policies p on p.schemaname = t.schemaname and p.tablename = t.tablename
      where t.schemaname = 'public'
      group by t.tablename, t.rowsecurity;
    `);
    expect(tables.length).toBe(11);
    for (const tbl of tables) {
      expect(tbl.rowsecurity, `${tbl.tablename} RLS`).toBe(true);
      expect(tbl.policies, `${tbl.tablename} policy count`).toBe(0);
    }

    const { rows: buckets } = await pool.query(
      "select public, file_size_limit::int, allowed_mime_types from storage.buckets where id = 'gallery'",
    );
    expect(buckets).toHaveLength(1);
    expect(buckets[0].public).toBe(true);
    expect(buckets[0].file_size_limit).toBe(262144);
  });

  it('handles 600 parallel register_student calls with pass_limit=500 -> exactly 500 confirmed, 100 waiting, 0 duplicates', async () => {
    await pool.query(`
      update public.events set pass_limit = 500, registration_open = true where id = 1;
      insert into public.roll_master (event_id, roll_no, name)
      select 1, 'TEST' || lpad(n::text, 4, '0'), 'Student ' || n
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
});
