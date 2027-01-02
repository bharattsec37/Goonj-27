/**
 * backend/scripts/check-prod-readiness.mjs
 *
 * Strictly READ-ONLY production readiness & security audit (`npm run prod:check`, Task B.3).
 * Safe to run against PRODUCTION (`supabase-pink-compass`) or DEV (`Goonj`).
 *
 * Verifies WITHOUT writing a single byte:
 *   1. Env sanity (valid URL/keys, zero leading/trailing whitespace or newlines; never prints values).
 *   2. schema_ok across migrations 001-009.
 *   3. RLS enabled on all 15 public tables and 0 RLS policies on public + 0 write policies on storage.objects.
 *   4. Function grants on all 21 public functions (anon=false, authenticated=false, service_role=true,
 *      SECURITY DEFINER=true, explicit search_path=true).
 *   5. Table grants on all 15 public tables (service_role CRUD=true, anon=none, authenticated=none).
 *   6. Storage buckets `gallery` (public, 262144 bytes) and `frames` (public, 524288 bytes).
 *   7. At least one active Super Admin exists in `admins` AND real distinct bcrypt hashes exist in `settings`.
 *   8. Active event registration state and counts (branches, roll_master, registered, confirmed, waiting,
 *      attended, photo_frames, site_content).
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { EnvError, loadDbEnv, loadEnv, loadEnvFileSafely } from '../src/config/env.js';
import { formatDisplayDate } from '../src/lib/dateFormat.js';
import { isBcryptHash } from '../src/lib/passwords.js';
import { EXPECTED_MIGRATIONS, createDb, createRepositories } from '../src/repositories/index.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const backendRoot = path.resolve(__dirname, '..');

const EXPECTED_TABLE_COUNT = 15;
const EXPECTED_FUNCTION_COUNT = 21;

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

export async function runProdReadinessCheck({
  envSource = process.env,
  repositories = null,
  db = null,
  writeOut = (s) => process.stdout.write(s),
} = {}) {
  let failures = 0;
  const check = (ok, label, detail = '') => {
    const tag = ok ? '[PASS]' : '[FAIL]';
    if (!ok) failures += 1;
    writeOut(`  ${tag} ${label}${detail ? ` - ${detail}` : ''}\n`);
  };

  // 1. Environment sanity (never prints values)
  const hasFullAppVars = Boolean(envSource.JWT_SECRET || envSource.CRON_SECRET);
  const env = hasFullAppVars ? loadEnv(envSource) : loadDbEnv(envSource);
  const targetHost = new URL(env.SUPABASE_URL).host;

  writeOut(`\nGoonj Pass - Read-Only Production Readiness Check (target: ${targetHost})\n`);
  writeOut('-'.repeat(76) + '\n');

  check(
    true,
    'Environment sanity (no whitespace/newlines)',
    hasFullAppVars
      ? 'SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, JWT_SECRET, CRON_SECRET validated'
      : 'SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY validated (DB-only session mode)',
  );

  const client = db ?? createDb(env);
  const repos = repositories ?? createRepositories(client, env);

  // 2. Schema status
  const schema = await repos.getSchemaStatus();
  const missingIds = Array.isArray(schema?.missing) ? schema.missing : [];
  check(
    Boolean(schema?.schema_ok) && missingIds.length === 0,
    `Migrations 001-${EXPECTED_MIGRATIONS[EXPECTED_MIGRATIONS.length - 1].id} (schema_ok)`,
    schema?.schema_ok
      ? 'all 9 migrations OK'
      : `missing: ${missingIds.join(', ') || 'unknown'}`,
  );

  if (!schema?.schema_ok) {
    for (const m of schema?.migrations ?? []) {
      if (!m.ok) {
        const detail = Array.isArray(m.missing) && m.missing.length ? m.missing.join(', ') : m.file;
        writeOut(`         -> [${m.id}] backend/db/migrations/${m.file} (${detail})\n`);
      }
    }
    writeOut('-'.repeat(76) + '\n');
    return { ok: false, failures };
  }

  // 3. Catalog security audit via read-only prod_readiness_audit() RPC
  const audit = await repos.getProdReadinessAudit();

  const rlsTables = audit?.rls_tables ?? [];
  const badRls = rlsTables.filter((t) => !t.rls_enabled);
  const badPol = rlsTables.filter((t) => Number(t.policy_count) !== 0);
  check(
    rlsTables.length === EXPECTED_TABLE_COUNT && badRls.length === 0,
    `RLS enabled on all ${EXPECTED_TABLE_COUNT} public tables`,
    `found=${rlsTables.length}${badRls.length ? ` rls_off=${badRls.map((t) => t.table_name).join(',')}` : ''}`,
  );
  check(
    rlsTables.length === EXPECTED_TABLE_COUNT && badPol.length === 0,
    'Zero RLS policies on all public tables',
    badPol.length
      ? `unexpected policies on: ${badPol.map((t) => `${t.table_name}(${t.policy_count})`).join(',')}`
      : '0 policies across 15 tables',
  );

  const storageWrites = audit?.storage_write_policies ?? [];
  check(
    storageWrites.length === 0,
    'Zero write policies on storage.objects',
    storageWrites.length
      ? `unexpected: ${storageWrites.map((p) => p.policyname).join(',')}`
      : '0 write policies',
  );

  const fnGrants = audit?.function_grants ?? [];
  const badFns = fnGrants.filter(
    (f) =>
      f.anon_can_execute ||
      f.authenticated_can_execute ||
      !f.service_role_can_execute ||
      !f.security_definer ||
      !f.has_search_path,
  );
  check(
    fnGrants.length === EXPECTED_FUNCTION_COUNT && badFns.length === 0,
    `Function grants & search_path (${EXPECTED_FUNCTION_COUNT} public RPCs)`,
    badFns.length
      ? `misconfigured: ${badFns.map((f) => f.signature).join('; ')}`
      : `found=${fnGrants.length}, anon=0, authenticated=0, service_role=${fnGrants.length}`,
  );

  const tblGrants = audit?.table_grants ?? [];
  const badTbls = tblGrants.filter(
    (t) => !t.service_role_has_crud || t.anon_has_any || t.authenticated_has_any,
  );
  check(
    tblGrants.length === EXPECTED_TABLE_COUNT && badTbls.length === 0,
    `Table privileges (${EXPECTED_TABLE_COUNT} public tables)`,
    badTbls.length
      ? `misconfigured: ${badTbls.map((t) => t.table_name).join(', ')}`
      : 'service_role=CRUD, anon=none, authenticated=none',
  );

  const buckets = audit?.buckets ?? [];
  const galleryBucket = buckets.find((b) => b.id === 'gallery');
  const framesBucket = buckets.find((b) => b.id === 'frames');
  check(
    Boolean(
      galleryBucket &&
        galleryBucket.public === true &&
        Number(galleryBucket.file_size_limit) === 262144,
    ),
    'Storage bucket "gallery"',
    galleryBucket
      ? `public=${galleryBucket.public} limit=${galleryBucket.file_size_limit}B`
      : 'MISSING',
  );
  check(
    Boolean(
      framesBucket &&
        framesBucket.public === true &&
        Number(framesBucket.file_size_limit) === 524288,
    ),
    'Storage bucket "frames"',
    framesBucket
      ? `public=${framesBucket.public} limit=${framesBucket.file_size_limit}B`
      : 'MISSING',
  );

  // 4. Provisioned Super Admin & bcrypt password hashes (read-only)
  const [adminList, adminHash, superHash] = await Promise.all([
    repos.admins.list(),
    repos.settings.get('admin_password_hash'),
    repos.settings.get('super_password_hash'),
  ]);

  const activeSupers = adminList.filter((a) => a.is_super && a.active);
  const activeRegulars = adminList.filter((a) => !a.is_super && a.active);
  const validAdminBcrypt = isBcryptHash(adminHash);
  const validSuperBcrypt = isBcryptHash(superHash);
  const distinctRoleHashes = validAdminBcrypt && validSuperBcrypt && adminHash !== superHash;

  check(
    activeSupers.length >= 1,
    'Active Super Admin account exists',
    activeSupers.length
      ? `super_ids=[${activeSupers.map((a) => a.id).join(', ')}], active_regular_admins=${activeRegulars.length}`
      : 'NONE',
  );
  check(
    validSuperBcrypt && validAdminBcrypt && distinctRoleHashes,
    'Provisioned bcrypt role password hashes in settings',
    `super_hash=${validSuperBcrypt ? 'bcrypt' : 'UNPROVISIONED'} admin_hash=${validAdminBcrypt ? 'bcrypt' : 'UNPROVISIONED'} distinct=${distinctRoleHashes}`,
  );

  // 5. Active event, registration state, and counts (read-only)
  const dash = await repos.getAdminDashboard();
  check(
    Boolean(dash?.ok && dash.event),
    'Active event row present',
    dash?.ok
      ? `id=${dash.event.id} "${dash.event.name}" (${formatDisplayDate(dash.event.event_date)} @ ${dash.event.venue})`
      : dash?.message || 'NO_ACTIVE_EVENT',
  );

  if (dash?.ok && dash.event) {
    const c = dash.counters;
    const s = dash.signals;
    writeOut('-'.repeat(76) + '\n');
    writeOut('  State & Counts Summary (Read-Only):\n');
    writeOut(
      `    Registration      : ${dash.event.registration_open ? 'OPEN' : 'CLOSED'} (pass_limit=${c.limit})\n`,
    );
    writeOut(
      `    Active branches   : ${s.activeBranches.length}${s.activeBranches.length ? ` (${s.activeBranches.map((b) => `${b.name}:${b.roll_count}`).join(', ')})` : ''}\n`,
    );
    writeOut(
      `    Roll master rows  : ${s.totalRolls} (unassigned=${s.unassignedRolls})\n`,
    );
    writeOut(
      `    Registrations     : ${c.registered} total (confirmed=${c.confirmed}, waiting=${c.waiting}, attended=${c.attended})\n`,
    );
    writeOut(
      `    Homepage & Frames : homepage_published=${s.homepagePublished}, active_frames=${s.activeFrames}\n`,
    );
    writeOut(
      `    Photo Drive URLs  : upload=${dash.event.upload_drive_url ? 'set' : 'unset'}, official=${dash.event.main_drive_url ? 'set' : 'unset'}\n`,
    );
  }

  writeOut('-'.repeat(76) + '\n');
  if (failures > 0) {
    writeOut(`FAIL: prod:check detected ${failures} failing readiness check(s).\n\n`);
    return { ok: false, failures };
  }

  writeOut('PASS: All production security, schema, bucket, and admin checks passed.\n\n');
  return { ok: true, failures: 0 };
}

const isDirectRun =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isDirectRun) {
  const opts = parseArgs(process.argv.slice(2));
  if (!opts.noEnvFile) {
    loadEnvFileSafely(opts.envFile, { explicit: opts.explicitEnvFile });
  }
  runProdReadinessCheck()
    .then((res) => {
      if (!res.ok) process.exit(1);
    })
    .catch((err) => {
      if (err instanceof EnvError) {
        process.stderr.write(`FAIL: prod:check environment error:\n${err.message}\n`);
        process.exit(1);
      }
      process.stderr.write(`FAIL: prod:check failed: ${err.message}\n`);
      process.exit(1);
    });
}
