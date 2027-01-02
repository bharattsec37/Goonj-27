/**
 * backend/scripts/check-db-schema.mjs
 *
 * Strictly read-only migration status check (Task B.3).
 * Works against any Supabase project pointed to by shell env vars (SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY)
 * or backend/.env. Prints OK or MISSING for migrations 001 through 009 with exact file paths
 * and per-migration missing object/privilege details. Exits 1 if any migration is missing.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { EnvError, loadDbEnv, loadEnvFileSafely } from '../src/config/env.js';
import { EXPECTED_MIGRATIONS, createDb, createRepositories } from '../src/repositories/index.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const backendRoot = path.resolve(__dirname, '..');

function parseArgs(argv) {
  const opts = { envFile: path.join(backendRoot, '.env'), explicitEnvFile: false, noEnvFile: false };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--env-file' && argv[i + 1]) {
      opts.envFile = path.resolve(argv[i + 1]);
      opts.explicitEnvFile = true;
      i += 1;
    } else if (argv[i] === '--no-env-file') {
      opts.noEnvFile = true;
    }
  }
  return opts;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (!opts.noEnvFile) {
    loadEnvFileSafely(opts.envFile, { explicit: opts.explicitEnvFile });
  }

  const env = loadDbEnv();
  const targetHost = new URL(env.SUPABASE_URL).host;
  const db = createDb(env);
  const repos = createRepositories(db, env);

  const status = await repos.getSchemaStatus();
  const byId = new Map((status.migrations ?? []).map((m) => [m.id, m]));

  process.stdout.write(`\nGoonj Pass - Database Migration Status (target: ${targetHost})\n`);
  process.stdout.write('-'.repeat(72) + '\n');

  let missingCount = 0;
  for (const mig of EXPECTED_MIGRATIONS) {
    const entry = byId.get(mig.id);
    const ok = entry?.ok === true;
    if (!ok) missingCount += 1;
    const tag = ok ? 'OK     ' : 'MISSING';
    const relPath = `backend/db/migrations/${mig.file}`;
    const details =
      !ok && Array.isArray(entry?.missing) && entry.missing.length > 0
        ? `  -> missing: ${entry.missing.join(', ')}`
        : '';
    process.stdout.write(`  [${tag}]  ${mig.id}  ${relPath}${details}\n`);
  }

  process.stdout.write('-'.repeat(72) + '\n');

  if (missingCount > 0 || !status.schema_ok) {
    process.stderr.write(
      `FAIL: Database is behind (${missingCount} migration(s) MISSING). Run the MISSING file(s) in order in Supabase SQL Editor.\n\n`,
    );
    process.exit(1);
  }

  process.stdout.write('PASS: Database schema is up to date (001-009 OK).\n\n');
}

main().catch((err) => {
  if (err instanceof EnvError) {
    process.stderr.write(`FAIL: db:check environment error:\n${err.message}\n`);
    process.exit(1);
  }
  process.stderr.write(`FAIL: db:check failed: ${err.message}\n`);
  process.exit(1);
});
