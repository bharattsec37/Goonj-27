import { describe, expect, it } from 'vitest';
import { EnvError, loadDbEnv, loadEnv } from '../../src/config/env.js';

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

describe('env validation (fail-fast, no mock fallback)', () => {
  it('refuses to start when SUPABASE_SERVICE_ROLE_KEY is missing', () => {
    const missingKey = { ...validEnv, SUPABASE_SERVICE_ROLE_KEY: '' };
    expect(() => loadEnv(missingKey)).toThrow(EnvError);
    expect(() => loadDbEnv(missingKey)).toThrow(EnvError);
  });

  it('refuses to start when JWT_SECRET is shorter than 32 characters', () => {
    expect(() => loadEnv({ ...validEnv, JWT_SECRET: 'too-short' })).toThrow(EnvError);
  });

  it('parses and freezes a complete valid environment', () => {
    const parsed = loadEnv(validEnv);
    expect(parsed.PORT).toBe(4000);
    expect(Object.isFrozen(parsed)).toBe(true);
  });
});
