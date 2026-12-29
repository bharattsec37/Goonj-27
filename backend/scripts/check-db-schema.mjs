/**
 * backend/scripts/check-db-schema.mjs
 *
 * Prints OK or MISSING for each numbered database migration (001 through 009)
 * with the exact file path to run in Supabase SQL Editor. Exits 1 if any migration is missing.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadDbEnv } from '../src/config/env.js';
import { EXPECTED_MIGRATIONS, createDb, createRepositories } from '../src/repositories/index.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const backendRoot = path.resolve(__dirname, '..');

async function main() {
  const envFile = path.join(backendRoot, '.env');
  if (fs.existsSync(envFile) && typeof process.loadEnvFile === 'function') {
    process.loadEnvFile(envFile);
  }

  const env = loadDbEnv();
  const db = createDb(env);
  const repos = createRepositories(db, env);

  const status = await repos.getSchemaStatus();
  const byId = new Map((status.migrations ?? []).map((m) => [m.id, Boolean(m.ok)]));

  process.stdout.write('\nGoonj Pass — Database Migration Status\n');
  process.stdout.write('─'.repeat(70) + '\n');

  let missingCount = 0;
  for (const mig of EXPECTED_MIGRATIONS) {
    const ok = byId.get(mig.id) === true;
    if (!ok) missingCount += 1;
    const tag = ok ? 'OK     ' : 'MISSING';
    const relPath = `backend/db/migrations/${mig.file}`;
    process.stdout.write(`  [${tag}]  ${mig.id}  ${relPath}\n`);
  }

  process.stdout.write('─'.repeat(70) + '\n');

  if (missingCount > 0) {
    process.stderr.write(
      `✗ Database is behind (${missingCount} migration(s) MISSING). Run the MISSING file(s) in order in Supabase SQL Editor.\n\n`,
    );
    process.exit(1);
  }

  process.stdout.write('✓ Database schema is up to date (001–009 OK).\n\n');
}

main().catch((err) => {
  process.stderr.write(`✗ db:check failed: ${err.message}\n`);
  process.exit(1);
});
