/**
 * scripts/load-test.js
 *
 * Simulates 600 concurrent users each performing:
 *   1. GET /api/public/config
 *   2. POST /api/register  (or reuse an existing token if already registered)
 *   3. POST /api/status    × 3  (waiting-screen polling simulation)
 *   4. GET /api/gallery
 *
 * Reports per-endpoint: p50, p95, p99 latency, error rate.
 * Target: p95 < 1000 ms, 0 % errors.
 *
 * Usage:
 *   BASE_URL=https://your-deploy.vercel.app EVENT_ID=1 node scripts/load-test.js
 *
 * Pre-requisites (same as concurrency-test.mjs):
 *   - 600 rolls TEST0001–TEST0600 in roll_master for event EVENT_ID
 *   - registration_open = true
 *   - pass_limit = 500
 *
 * DRY-RUN (no live server):
 *   DRY_RUN=1 node scripts/load-test.js
 */

import { assertDestructiveAllowed } from './lib/destructiveGuard.js';

const BASE_URL = process.env.BASE_URL  || 'http://localhost:4000';
const EVENT_ID = Number(process.env.EVENT_ID || 1);
const DRY_RUN  = process.env.DRY_RUN === '1';

if (!DRY_RUN) {
  assertDestructiveAllowed({ targetUrl: BASE_URL });
}
const USERS    = 600;

function colorize(msg, code) {
  const c = { green: '\x1b[32m', red: '\x1b[31m', yellow: '\x1b[33m', cyan: '\x1b[36m', reset: '\x1b[0m', bold: '\x1b[1m' };
  return `${c[code] || ''}${msg}${c.reset}`;
}

// ── Timing helpers ────────────────────────────────────────────
function percentile(sorted, p) {
  const idx = Math.ceil((p / 100) * sorted.length) - 1;
  return sorted[Math.max(0, idx)];
}

function stats(label, timings, errors) {
  const sorted = [...timings].sort((a, b) => a - b);
  const total  = timings.length;
  const errPct = total ? ((errors / (total + errors)) * 100).toFixed(1) : '0.0';
  const p50    = percentile(sorted, 50);
  const p95    = percentile(sorted, 95);
  const p99    = percentile(sorted, 99);
  const ok     = p95 < 1000 && errors === 0;
  const marker = ok ? colorize('✓', 'green') : colorize('✗', 'red');
  console.log(
    `  ${marker} ${label.padEnd(28)} ` +
    `p50=${String(p50).padStart(5)}ms  p95=${String(p95).padStart(5)}ms  p99=${String(p99).padStart(5)}ms  ` +
    `errors=${errors}/${total + errors} (${errPct}%)`
  );
  return { p50, p95, p99, errors, total, ok };
}

// ── Fake fetch for dry-run mode ───────────────────────────────
function fakeFetch(_url) {
  // Simulate 20–200 ms latency (Vercel + Supabase bom1 → Mumbai typical range)
  const latency = 20 + Math.random() * 180;
  return new Promise(resolve =>
    setTimeout(() => resolve({ ok: true, json: async () => ({ ok: true, status: 'confirmed', pass_token: 'drytoken', items: [], branches: [] }) }), latency)
  );
}

const fetchFn = DRY_RUN ? fakeFetch : fetch;

// ── Per-user scenario ─────────────────────────────────────────
async function runUser(userId) {
  const roll     = `TEST${String(userId).padStart(4, '0')}`;
  const results  = { config: null, register: null, status: [], gallery: null };

  // 1. Config
  let t = Date.now();
  try {
    const r = await fetchFn(`${BASE_URL}/api/public/config`);
    results.config = { ms: Date.now() - t, ok: r.ok };
  } catch { results.config = { ms: Date.now() - t, ok: false }; }

  // 2. Register
  t = Date.now();
  let token = null;
  try {
    const r  = await fetchFn(`${BASE_URL}/api/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ event_id: EVENT_ID, name: `Student ${userId}`, branch: 'Computer Science', roll_no: roll }),
    });
    const d = await r.json();
    results.register = { ms: Date.now() - t, ok: r.ok || d.code === 'ALREADY_REGISTERED' };
    token = d.pass_token || null;
  } catch { results.register = { ms: Date.now() - t, ok: false }; }

  // 3. Status × 3 (simulate waiting-screen polls)
  if (token) {
    for (let i = 0; i < 3; i++) {
      t = Date.now();
      try {
        const r = await fetchFn(`${BASE_URL}/api/status`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token }),
        });
        results.status.push({ ms: Date.now() - t, ok: r.ok });
      } catch { results.status.push({ ms: Date.now() - t, ok: false }); }
      // Jitter between polls
      await new Promise(r => setTimeout(r, 100 + Math.random() * 200));
    }
  }

  // 4. Gallery
  t = Date.now();
  try {
    const r = await fetchFn(`${BASE_URL}/api/gallery`);
    results.gallery = { ms: Date.now() - t, ok: r.ok };
  } catch { results.gallery = { ms: Date.now() - t, ok: false }; }

  return results;
}

// ── Main ──────────────────────────────────────────────────────
(async () => {
  console.log(colorize(`\nGoonj Pass — Load Test${DRY_RUN ? ' (DRY RUN)' : ''}`, 'bold'));
  console.log(`  BASE_URL : ${BASE_URL}`);
  console.log(`  EVENT_ID : ${EVENT_ID}`);
  console.log(`  USERS    : ${USERS}`);
  if (DRY_RUN) console.log(colorize('  ⚠ DRY RUN — no real HTTP requests (simulated latency 20–200 ms)', 'yellow'));
  console.log('');

  const start = Date.now();

  // Fire all users concurrently
  const allResults = await Promise.all(
    Array.from({ length: USERS }, (_, i) => runUser(i + 1))
  );

  const wallMs = Date.now() - start;

  // Collect per-endpoint timings
  const configT   = [], registerT  = [], statusT    = [], galleryT   = [];
  const configE   = { n: 0 }, registerE = { n: 0 }, statusE = { n: 0 }, galleryE = { n: 0 };

  for (const r of allResults) {
    if (r.config)   { configT.push(r.config.ms);   if (!r.config.ok)   configE.n++;   }
    if (r.register) { registerT.push(r.register.ms); if (!r.register.ok) registerE.n++; }
    for (const s of r.status) { statusT.push(s.ms); if (!s.ok) statusE.n++; }
    if (r.gallery)  { galleryT.push(r.gallery.ms);  if (!r.gallery.ok)  galleryE.n++;  }
  }

  console.log(colorize('Results (p95 target < 1000 ms, error rate target 0 %):', 'cyan'));
  const r1 = stats('GET /api/public/config',  configT,   configE.n);
  const r2 = stats('POST /api/register',      registerT, registerE.n);
  const r3 = stats('POST /api/status (×3)',   statusT,   statusE.n);
  const r4 = stats('GET /api/gallery',        galleryT,  galleryE.n);

  const allOk = r1.ok && r2.ok && r3.ok && r4.ok;
  const totalReqs = configT.length + registerT.length + statusT.length + galleryT.length;
  const totalErrs = configE.n + registerE.n + statusE.n + galleryE.n;

  console.log('');
  console.log(`  Total requests  : ${totalReqs}`);
  console.log(`  Total errors    : ${totalErrs}`);
  console.log(`  Wall-clock time : ${(wallMs / 1000).toFixed(1)} s`);
  console.log('');

  if (DRY_RUN) {
    console.log(colorize('  DRY RUN complete. Run without DRY_RUN=1 against a live deploy to get real numbers.', 'yellow'));
    console.log(colorize('  Real command:', 'yellow'));
    console.log('  BASE_URL=https://your-deploy.vercel.app EVENT_ID=1 node scripts/load-test.js\n');
  } else if (allOk) {
    console.log(colorize('  ✓ All targets met.\n', 'green'));
  } else {
    console.log(colorize('  ✗ One or more targets missed. Check Vercel and Supabase region settings.\n', 'red'));
    console.log('  Bottleneck tips:');
    if (!r2.ok) console.log('    - register: ensure register_student RPC uses FOR UPDATE row lock (already in migration)');
    if (!r3.ok) console.log('    - status: ensure registrations(pass_token) index exists (in migration)');
    if (!r1.ok) console.log('    - config: add Cache-Control s-maxage=60 (already set in api/public/config.js)');
    console.log('');
  }

  process.exit(allOk || DRY_RUN ? 0 : 1);
})();
