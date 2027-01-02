import { describe, expect, it } from 'vitest';
import { createVercelHandler } from '../../../api/index.js';
import { assertDestructiveAllowed } from '../../scripts/lib/destructiveGuard.js';
import { runProdReadinessCheck } from '../../scripts/check-prod-readiness.mjs';
import { EnvError, loadDbEnv, loadEnv } from '../../src/config/env.js';
import { formatDisplayDate } from '../../src/lib/dateFormat.js';
import { createFakeRepositoriesForContractTestsOnly } from '../fakes/fakeRepositories.js';

const validEnv = {
  NODE_ENV: 'test',
  PORT: '4000',
  LOG_LEVEL: 'silent',
  SUPABASE_URL: 'https://example.supabase.co',
  SUPABASE_SERVICE_ROLE_KEY: 'fake_srv_key_0123456789abcdef0123456789',
  JWT_SECRET: '0123456789abcdef0123456789abcdef0123456789abcdef',
  ADMIN_COOKIE_NAME: 'goonj_admin',
  CRON_SECRET: '0123456789abcdef0123456789abcdef',
};

describe('env validation, Vercel boot shim, destructive guard, date format & prod:check', () => {
  it('refuses to start when SUPABASE_SERVICE_ROLE_KEY is missing', () => {
    const missingKey = { ...validEnv, SUPABASE_SERVICE_ROLE_KEY: '' };
    expect(() => loadEnv(missingKey)).toThrow(EnvError);
    expect(() => loadDbEnv(missingKey)).toThrow(EnvError);
  });

  it('refuses to start when JWT_SECRET is shorter than 32 characters', () => {
    expect(() => loadEnv({ ...validEnv, JWT_SECRET: 'too-short' })).toThrow(EnvError);
  });

  it('rejects leading/trailing whitespace or newlines in env values, naming the variable and never printing the value', () => {
    const secretVal = 'super_secret_with_newline_0123456789abcdef\n';
    try {
      loadEnv({ ...validEnv, SUPABASE_SERVICE_ROLE_KEY: secretVal });
      throw new Error('Expected EnvError');
    } catch (err) {
      expect(err).toBeInstanceOf(EnvError);
      expect(err.invalidVars).toContain('SUPABASE_SERVICE_ROLE_KEY');
      expect(err.message).toContain('SUPABASE_SERVICE_ROLE_KEY');
      expect(err.message).not.toContain('super_secret_with_newline');
    }

    const trailingSpaceSecret = '  0123456789abcdef0123456789abcdef  ';
    try {
      loadEnv({ ...validEnv, CRON_SECRET: trailingSpaceSecret });
      throw new Error('Expected EnvError');
    } catch (err) {
      expect(err).toBeInstanceOf(EnvError);
      expect(err.invalidVars).toContain('CRON_SECRET');
      expect(err.message).toContain('CRON_SECRET');
      expect(err.message).not.toContain('0123456789abcdef');
    }
  });

  it('ignores extra Vercel Supabase integration variables without failing or exposing them', () => {
    const withVercelIntegrationVars = {
      ...validEnv,
      POSTGRES_URL: 'postgres://user:pass@pooler.supabase.com:6543/postgres',
      POSTGRES_PRISMA_URL: 'postgres://user:pass@pooler.supabase.com:6543/postgres?pgbouncer=true',
      POSTGRES_URL_NON_POOLING: 'postgres://user:pass@db.supabase.co:5432/postgres',
      SUPABASE_SECRET_KEY: 'vercel_managed_secret_key_value',
      SUPABASE_ANON_KEY: 'vercel_managed_anon_key_value',
      NEXT_PUBLIC_SUPABASE_URL: 'https://example.supabase.co',
    };
    const parsed = loadEnv(withVercelIntegrationVars);
    expect(parsed.PORT).toBe(4000);
    expect(Object.isFrozen(parsed)).toBe(true);
    expect('POSTGRES_URL' in parsed).toBe(false);
    expect('SUPABASE_SECRET_KEY' in parsed).toBe(false);
  });

  it('catches boot errors in api/index.js shim, returns 503 SERVER_MISCONFIGURED + requestId, and logs ONLY var names', async () => {
    const logged = [];
    const badSecret = 'secret_value_that_must_never_be_logged\n';
    const handler = createVercelHandler({
      loadAppModule: async () => ({
        createApp: () => {
          loadEnv({
            ...validEnv,
            JWT_SECRET: undefined,
            CRON_SECRET: badSecret,
          });
        },
      }),
      envSource: () => ({
        SUPABASE_URL: validEnv.SUPABASE_URL,
        SUPABASE_SERVICE_ROLE_KEY: validEnv.SUPABASE_SERVICE_ROLE_KEY,
        CRON_SECRET: badSecret,
      }),
      logError: (line) => logged.push(line),
    });

    const headers = new Map();
    let bodyText = '';
    const res = {
      statusCode: 200,
      setHeader(k, v) {
        headers.set(k.toLowerCase(), v);
      },
      end(chunk) {
        bodyText = chunk;
      },
    };

    await handler({ headers: { 'x-vercel-id': 'bom1::req-boot-503' } }, res);

    expect(res.statusCode).toBe(503);
    expect(headers.get('cache-control')).toBe('no-store');
    expect(headers.get('x-request-id')).toBe('bom1::req-boot-503');

    const payload = JSON.parse(bodyText);
    expect(payload).toEqual({
      ok: false,
      code: 'SERVER_MISCONFIGURED',
      message: 'Server configuration error. Check deployment environment variables.',
      requestId: 'bom1::req-boot-503',
    });

    expect(logged).toHaveLength(1);
    expect(logged[0]).not.toContain('secret_value_that_must_never_be_logged');
    expect(logged[0]).not.toContain(validEnv.SUPABASE_SERVICE_ROLE_KEY);
    const logJson = JSON.parse(logged[0]);
    expect(logJson.code).toBe('SERVER_MISCONFIGURED');
    expect(logJson.invalidEnvVars).toEqual(expect.arrayContaining(['CRON_SECRET', 'JWT_SECRET']));
    expect(logJson.missingRequiredVars).toContain('JWT_SECRET');
  });

  it('enforces DEV_PROJECT_URL in assertDestructiveAllowed against Production, Preview, and localhost-to-Prod leaks', () => {
    const prevAllow = process.env.ALLOW_DESTRUCTIVE_TESTS;
    try {
      process.env.ALLOW_DESTRUCTIVE_TESTS = 'no';
      expect(() =>
        assertDestructiveAllowed({
          targetUrl: 'https://dev-proj.supabase.co',
          devUrl: 'https://dev-proj.supabase.co',
          supabaseUrl: 'https://dev-proj.supabase.co',
        }),
      ).toThrow(/ALLOW_DESTRUCTIVE_TESTS=yes/);

      process.env.ALLOW_DESTRUCTIVE_TESTS = 'yes';

      // Missing DEV_PROJECT_URL -> refused even on localhost!
      expect(() =>
        assertDestructiveAllowed({
          targetUrl: 'http://localhost:4000',
          devUrl: '',
          supabaseUrl: 'https://dev-proj.supabase.co',
        }),
      ).toThrow(/DEV_PROJECT_URL must be set/);

      // Preview deployment URL -> refused!
      expect(() =>
        assertDestructiveAllowed({
          targetUrl: 'https://goonj-git-feature-team.vercel.app',
          devUrl: 'https://dev-proj.supabase.co',
          supabaseUrl: 'https://dev-proj.supabase.co',
        }),
      ).toThrow(/Preview and Production deployments are blocked/);

      // Production Supabase URL -> refused!
      expect(() =>
        assertDestructiveAllowed({
          targetUrl: 'https://pink-compass-prod.supabase.co',
          devUrl: 'https://dev-proj.supabase.co',
          supabaseUrl: 'https://pink-compass-prod.supabase.co',
        }),
      ).toThrow(/does not match DEV_PROJECT_URL/);

      // Localhost server pointing at Production SUPABASE_URL -> refused!
      expect(() =>
        assertDestructiveAllowed({
          targetUrl: 'http://localhost:4000',
          devUrl: 'https://dev-proj.supabase.co',
          supabaseUrl: 'https://pink-compass-prod.supabase.co',
        }),
      ).toThrow(/active Supabase origin/);

      // Exact DEV_PROJECT_URL match -> allowed!
      expect(() =>
        assertDestructiveAllowed({
          targetUrl: 'https://dev-proj.supabase.co',
          devUrl: 'https://dev-proj.supabase.co',
          supabaseUrl: 'https://dev-proj.supabase.co',
        }),
      ).not.toThrow();
    } finally {
      if (prevAllow === undefined) delete process.env.ALLOW_DESTRUCTIVE_TESTS;
      else process.env.ALLOW_DESTRUCTIVE_TESTS = prevAllow;
    }
  });

  it('formats YYYY-MM-DD and ISO timestamps as "8 January 2027" in en-IN / Asia/Kolkata with zero day shift', () => {
    expect(formatDisplayDate('2027-01-08')).toBe('8 January 2027');
    expect(formatDisplayDate('2027-02-15')).toBe('15 February 2027');
    expect(formatDisplayDate('2027-12-31')).toBe('31 December 2027');
    // 2027-01-07T20:00:00Z is 2027-01-08 01:30 IST -> 8 January 2027
    expect(formatDisplayDate('2027-01-07T20:00:00.000Z')).toBe('8 January 2027');
    expect(formatDisplayDate('')).toBe('');
  });

  it('verifies read-only prod:check passes when healthy and fails when schema is behind or Super Admin is unprovisioned', async () => {
    const healthyRepos = createFakeRepositoriesForContractTestsOnly();
    const linesOk = [];
    const okRes = await runProdReadinessCheck({
      envSource: validEnv,
      repositories: healthyRepos,
      writeOut: (s) => linesOk.push(s),
    });
    expect(okRes.ok).toBe(true);
    expect(okRes.failures).toBe(0);
    expect(linesOk.join('')).not.toContain(validEnv.SUPABASE_SERVICE_ROLE_KEY);

    const behindRepos = createFakeRepositoriesForContractTestsOnly({ schemaBehindIds: ['009'] });
    const behindRes = await runProdReadinessCheck({
      envSource: validEnv,
      repositories: behindRepos,
      writeOut: () => {},
    });
    expect(behindRes.ok).toBe(false);
    expect(behindRes.failures).toBeGreaterThan(0);

    const unprovRepos = createFakeRepositoriesForContractTestsOnly();
    await unprovRepos.settings.set('super_password_hash', '$UNCONFIGURED');
    const unprovRes = await runProdReadinessCheck({
      envSource: validEnv,
      repositories: unprovRepos,
      writeOut: () => {},
    });
    expect(unprovRes.ok).toBe(false);
    expect(unprovRes.failures).toBeGreaterThan(0);
  });
});
