import { z } from 'zod';

export class EnvError extends Error {
  constructor(message) {
    super(message);
    this.name = 'EnvError';
  }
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

function parse(schema, source) {
  const result = schema.safeParse(source);
  if (result.success) return Object.freeze(result.data);
  const lines = result.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`);
  throw new EnvError(
    `Invalid environment, the app will not start:\n${lines.join('\n')}\n` +
      'Copy backend/.env.example to backend/.env and fill in every value (see docs/SETUP.md).',
  );
}

/** Full runtime configuration. Throws EnvError listing every bad variable (never its value). */
export const loadEnv = (source = process.env) => parse(appSchema, source);

/** Only what database-touching scripts need. */
export const loadDbEnv = (source = process.env) => parse(dbSchema, source);
