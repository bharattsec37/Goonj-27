/**
 * scripts/admin-auth-test.mjs
 *
 * Tests:
 *   1. Non-super admin gets 403 on super-only routes
 *   2. A deactivated admin loses access immediately (401)
 *
 * Pre-requisites:
 *   - Deploy is running (or vercel dev)
 *   - SUPER_ID / SUPER_PW: a Super Admin account
 *   - REGULAR_ID: a non-super admin account (created during the test, cleaned up after)
 *   - All admins share the same ADMIN_PW
 *
 * Usage:
 *   BASE_URL=https://your-deploy.vercel.app \
 *   SUPER_ID=SUPER01 ADMIN_PW=yourpassword \
 *   node scripts/admin-auth-test.mjs
 */

import { assertDestructiveAllowed } from './lib/destructiveGuard.js';

const BASE      = process.env.BASE_URL   || 'http://localhost:4000';
assertDestructiveAllowed({ targetUrl: BASE });
const SUPER_ID  = process.env.SUPER_ID   || 'SUPER01';
const ADMIN_PW  = process.env.ADMIN_PW   || '';
const TEST_ID   = 'TEST_REGULAR_' + Date.now();

if (!ADMIN_PW) {
  console.error('Set ADMIN_PW env var before running this test.');
  process.exit(1);
}

function colorize(msg, code) {
  const c = { green: '\x1b[32m', red: '\x1b[31m', yellow: '\x1b[33m', reset: '\x1b[0m' };
  return `${c[code] || ''}${msg}${c.reset}`;
}
function pass(label) { console.log(colorize(`  ✓ ${label}`, 'green')); }
function fail(label) { console.log(colorize(`  ✗ ${label}`, 'red')); throw new Error(label); }

// Cookie jar per session
async function req(cookie, method, path, body) {
  const opts = {
    method,
    headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) },
    redirect: 'manual',
  };
  if (body) opts.body = JSON.stringify(body);
  const res = await fetch(BASE + path, opts);
  const setCookie = res.headers.get('set-cookie');
  let json = {};
  try { json = await res.json(); } catch {}
  return { status: res.status, json, setCookie };
}

function extractCookie(setCookieHeader, name) {
  if (!setCookieHeader) return null;
  const match = setCookieHeader.split(';')[0];
  if (match.startsWith(name + '=') || match.includes(name + '=')) return match;
  return null;
}

// ── Login helper ─────────────────────────────────────────────
async function login(adminId) {
  const { status, json, setCookie } = await req(null, 'POST', '/api/admin/login', {
    id: adminId, password: ADMIN_PW,
  });
  if (status !== 200 || !json.ok) throw new Error(`Login as ${adminId} failed: ${json.message}`);
  // Extract cookie string from Set-Cookie header
  const cookieName = process.env.ADMIN_COOKIE_NAME || 'goonj_admin';
  const cookie = extractCookie(setCookie, cookieName) || setCookie?.split(';')[0];
  return cookie;
}

// ── Tests ─────────────────────────────────────────────────────
async function test1_NonSuperGets403() {
  console.log('\n── Test 1: Non-super admin gets 403 on super-only routes ──────');

  // Create a non-super admin (need super cookie first)
  const superCookie = await login(SUPER_ID);
  const addRes = await req(superCookie, 'POST', '/api/admin/admins', {
    id: TEST_ID, name: 'Test Regular Admin', is_super: false,
  });
  if (addRes.status !== 201) fail(`Could not create test admin: ${JSON.stringify(addRes.json)}`);
  pass(`Created non-super test admin ${TEST_ID}`);

  // Login as the non-super admin
  const regularCookie = await login(TEST_ID);
  pass(`Logged in as non-super admin ${TEST_ID}`);

  // Try super-only: change password
  const pwRes = await req(regularCookie, 'POST', '/api/admin/admins', { new_password: 'hacked123' });
  if (pwRes.status === 403) pass('POST /api/admin/admins (change password) → 403 for non-super');
  else fail(`Expected 403, got ${pwRes.status} ${pwRes.json.code}`);

  // Try super-only: start new event
  const evRes = await req(regularCookie, 'POST', '/api/admin/event', {
    name: 'Hacked Event', event_date: '2099-01-01', venue: 'Nowhere', pass_limit: 1,
  });
  if (evRes.status === 403) pass('POST /api/admin/event → 403 for non-super');
  else fail(`Expected 403, got ${evRes.status} ${evRes.json.code}`);

  // Try super-only: set pass limit
  const limitRes = await req(regularCookie, 'PATCH', '/api/admin/qr', { event_id: 1, pass_limit: 9999 });
  if (limitRes.status === 403) pass('PATCH /api/admin/qr (set limit) → 403 for non-super');
  else fail(`Expected 403, got ${limitRes.status} ${limitRes.json.code}`);

  return superCookie;
}

async function test2_DeactivatedLosesAccessImmediately(superCookie) {
  console.log('\n── Test 2: Deactivated admin loses access immediately ─────────');

  // Log in as the test admin to get a valid cookie
  const regularCookie = await login(TEST_ID);
  pass(`Got valid session for ${TEST_ID}`);

  // Super deactivates the test admin
  const deacRes = await req(superCookie, 'PATCH', '/api/admin/admins', { id: TEST_ID, active: false });
  if (deacRes.status !== 200) fail(`Deactivate failed: ${deacRes.json.message}`);
  pass(`Deactivated ${TEST_ID} via super`);

  // Now try to use the still-valid cookie → should get 401
  const meRes = await req(regularCookie, 'GET', '/api/admin/me');
  if (meRes.status === 401) pass('Deactivated admin gets 401 on GET /api/admin/me');
  else fail(`Expected 401 after deactivation, got ${meRes.status}`);

  // Also try dashboard
  const dashRes = await req(regularCookie, 'GET', '/api/admin/dashboard');
  if (dashRes.status === 401) pass('Deactivated admin gets 401 on GET /api/admin/dashboard');
  else fail(`Expected 401 on dashboard, got ${dashRes.status}`);
}

async function cleanup(superCookie) {
  console.log('\n── Cleanup ─────────────────────────────────────────────────────');
  // Delete the test admin row (re-deactivate is enough; row stays in DB)
  const res = await req(superCookie, 'PATCH', '/api/admin/admins', { id: TEST_ID, active: false });
  console.log(`  Cleaned up test admin ${TEST_ID}: status ${res.status}`);
}

// ── Run ───────────────────────────────────────────────────────
(async () => {
  console.log(colorize('\nGoonj Pass — Admin Auth Tests', 'yellow'));
  console.log(`  BASE_URL : ${BASE}`);
  console.log(`  SUPER_ID : ${SUPER_ID}`);

  try {
    const superCookie = await test1_NonSuperGets403();
    await test2_DeactivatedLosesAccessImmediately(superCookie);
    await cleanup(superCookie);
    console.log(colorize('\n✓ All auth tests passed.\n', 'green'));
    process.exit(0);
  } catch (err) {
    console.log(colorize(`\n✗ Auth test failed: ${err.message}\n`, 'red'));
    process.exit(1);
  }
})();
