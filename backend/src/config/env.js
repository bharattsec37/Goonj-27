import fs from 'node:fs';
import { z } from 'zod';

export class EnvError extends Error {
  constructor(message, invalidVars = []) {
    super(message);
    this.name = 'EnvError';
    this.code = 'SERVER_MISCONFIGURED';
    this.invalidVars = Object.freeze([...new Set(invalidVars)]);
  }
}

export const REQUIRED_APP_ENV_NAMES = Object.freeze([
  'SUPABASE_URL',
  'SUPABASE_SERVICE_ROLE_KEY',
  'JWT_SECRET',
  'CRON_SECRET',
]);

export const REQUIRED_DB_ENV_NAMES = Object.freeze([
  'SUPABASE_URL',
  'SUPABASE_SERVICE_ROLE_KEY',
]);

const ALL_CHECKED_ENV_NAMES = Object.freeze([
  'NODE_ENV',
  'PORT',
  'LOG_LEVEL',
  'SUPABASE_URL',
  'SUPABASE_SERVICE_ROLE_KEY',
  'JWT_SECRET',
  'ADMIN_COOKIE_NAME',
  'CRON_SECRET',
]);

function findWhitespaceIssues(source, varNames) {
  const issues = [];
  if (!source || typeof source !== 'object') return issues;

  for (const name of varNames) {
    const raw = source[name];
    if (typeof raw !== 'string') continue;
    if (/[\r\n]/.test(raw)) {
      issues.push({
        name,
        message: 'Must not contain newline or carriage-return characters',
      });
    } else if (raw.length > 0 && (/^\s/.test(raw) || /\s$/.test(raw))) {
      issues.push({
        name,
        message: 'Must not have leading or trailing whitespace',
      });
    }
  }
  return issues;
}

const dbShape = {
  SUPABASE_URL: z.string().url(),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(20),
};

const dbSchema = z.object(dbShape);

const appSchema = z.object({
  ...dbShape,
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  JWT_SECRET: z.string().min(32),
  ADMIN_COOKIE_NAME: z
    .string()
    .regex(/^[A-Za-z0-9_]+$/)
    .default('goonj_admin'),
  CRON_SECRET: z.string().min(16),
});

function parse(schema, source, checkedNames) {
  const wsIssues = findWhitespaceIssues(source, checkedNames);
  const result = schema.safeParse(source);

  if (wsIssues.length === 0 && result.success) {
    return Object.freeze(result.data);
  }

  const invalidVars = [];
  const lines = [];

  for (const w of wsIssues) {
    invalidVars.push(w.name);
    lines.push(`  - ${w.name}: ${w.message}`);
  }

  if (!result.success) {
    for (const issue of result.error.issues) {
      const varName = issue.path.join('.') || 'env';
      invalidVars.push(varName);
      lines.push(`  - ${varName}: ${issue.message}`);
    }
  }

  throw new EnvError(
    `Invalid environment, the app will not start:\n${lines.join('\n')}\n` +
      'Check environment variable names above (values are never printed).',
    invalidVars,
  );
}

/**
 * Full runtime configuration.
 * Throws EnvError listing every invalid/missing variable NAME (never its value).
 * Extra variables (such as Vercel Supabase integration POSTGRES_URL* or SUPABASE_SECRET_KEY)
 * are ignored and excluded from the returned frozen object.
 */
export const loadEnv = (source = process.env) =>
  parse(appSchema, source, ALL_CHECKED_ENV_NAMES);

/** Only what database-touching CLI scripts need. */
export const loadDbEnv = (source = process.env) =>
  parse(dbSchema, source, REQUIRED_DB_ENV_NAMES);

/**
 * Loads `envFilePath` into `targetEnv` ONLY when neither SUPABASE_URL nor
 * SUPABASE_SERVICE_ROLE_KEY is already set in `targetEnv` (unless `explicit = true`).
 * Prevents silently mixing a PowerShell session PROD URL with a local DEV key from backend/.env.
 */
export function loadEnvFileSafely(envFilePath, { explicit = false, targetEnv = process.env } = {}) {
  const hasShellDbVar =
    Boolean(targetEnv.SUPABASE_URL) || Boolean(targetEnv.SUPABASE_SERVICE_ROLE_KEY);
  if (hasShellDbVar && !explicit) {
    return { loaded: false, reason: 'shell_env_present' };
  }
  if (envFilePath && fs.existsSync(envFilePath) && typeof process.loadEnvFile === 'function') {
    process.loadEnvFile(envFilePath);
    return { loaded: true, path: envFilePath };
  }
  return { loaded: false, reason: 'file_missing' };
}
