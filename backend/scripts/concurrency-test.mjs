/**
 * scripts/concurrency-test.mjs
 *
 * Fires 600 parallel POST /api/register calls against a running deploy
 * and asserts:
 *   - exactly 500 confirmed, 100 waiting
 *   - zero duplicate pass_tokens
 *   - zero 5xx errors
 *
 * Also tests:
 *   - ROLL_NOT_FOUND for a roll not in the master list
 *   - recover_pass lockout after 5 wrong name attempts
 *
 * Usage:
 *   BASE_URL=https://your-deploy.vercel.app EVENT_ID=1 node scripts/concurrency-test.mjs
 *
 * For local testing (needs `vercel dev` running):
 *   BASE_URL=http://localhost:3000 EVENT_ID=1 node scripts/concurrency-test.mjs
 *
 * Pre-requisites:
 *   1. The event must exist in the DB with pass_limit=500 and registration_open=true.
 *   2. Roll numbers TEST0001 … TEST0600 must exist in roll_master for that event.
 *      Run the seed SQL at the bottom of this file comment block to add them.
 *
 * Seed SQL (run in dev Supabase SQL Editor before the test — NEVER on prod):
 * ─────────────────────────────────────────────────────
 *   update public.branches set active = true where name = 'Computer Science';
 *   update public.events set pass_limit = 500, registration_open = true where id = 1;
 *   insert into public.roll_master (event_id, roll_no, name, branch_id)
 *   select 1, 'TEST' || lpad(n::text, 4, '0'), 'Student ' || n,
 *          (select id from public.branches where name = 'Computer Science')
 *   from generate_series(1, 600) as n
 *   on conflict do nothing;
 *
 *   -- Also add one roll with no name, for the NO_MASTER_NAME test
 *   insert into public.roll_master (event_id, roll_no, name, branch_id)
 *   values (1, 'NONAME01', null, (select id from public.branches where name = 'Computer Science'))
 *   on conflict do nothing;
 * ─────────────────────────────────────────────────────
 */

import http from 'node:http';
import https from 'node:https';
import { assertDestructiveAllowed } from './lib/destructiveGuard.js';

const BASE_URL   = process.env.BASE_URL  || 'http://localhost:4000';
assertDestructiveAllowed({ targetUrl: BASE_URL });
const EVENT_ID   = Number(process.env.EVENT_ID || 1);
const PASS_LIMIT = 500;
const TOTAL      = 600;
const BRANCH     = 'Computer Science';

const parsedBase = new URL(BASE_URL);
const isHttps    = parsedBase.protocol === 'https:';
const transport  = isHttps ? https : http;
const httpAgent  = new transport.Agent({ keepAlive: true, maxSockets: 100 });

// ── helpers ────────────────────────────────────────────────

function post(path, body) {
  const payload = JSON.stringify(body);
  const target = new URL(path, BASE_URL);
  return new Promise((resolve, reject) => {
    const req = transport.request(
      target,
      {
        method: 'POST',
        agent: httpAgent,
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(payload),
        },
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          let json = {};
          try {
            json = JSON.parse(Buffer.concat(chunks).toString('utf8'));
          } catch {
            json = {};
          }
          resolve({ status: res.statusCode ?? 0, body: json });
        });
      },
    );
    req.on('error', reject);
    req.write(payload);
    req.end();
  });
}

function pad(n, w = 4) {
  return String(n).padStart(w, '0');
}

function colorize(msg, code) {
  const colors = { green: '\x1b[32m', red: '\x1b[31m', yellow: '\x1b[33m', reset: '\x1b[0m' };
  return `${colors[code] || ''}${msg}${colors.reset}`;
}

function pass(label) { console.log(colorize(`  ✓ ${label}`, 'green')); }
function fail(label) { console.log(colorize(`  ✗ ${label}`, 'red')); throw new Error(label); }

// ── test 1: 600 parallel registrations ─────────────────────

async function testConcurrentRegistrations() {
  console.log('\n── Test 1: 600 parallel registrations (limit=500) ──────────');

  const tasks = Array.from({ length: TOTAL }, (_, i) => {
    const roll = `TEST${pad(i + 1)}`;
    return post('/api/register', {
      event_id: EVENT_ID,
      name:     `Student ${i + 1}`,
      branch:   BRANCH,
      roll_no:  roll,
    });
  });

  const results = await Promise.allSettled(tasks);

  let confirmed  = 0;
  let waiting    = 0;
  let serverErrs = 0;
  let otherErrs  = 0;
  const tokens   = new Set();

  for (const r of results) {
    if (r.status === 'rejected') { serverErrs++; continue; }
    const { status, body } = r.value;
    if (status >= 500) { serverErrs++; continue; }

    if (body.ok && body.status === 'confirmed') {
      confirmed++;
      if (body.pass_token) {
        if (tokens.has(body.pass_token)) {
          fail('Duplicate pass_token detected: ' + body.pass_token);
        }
        tokens.add(body.pass_token);
      }
    } else if (body.ok && body.status === 'waiting') {
      waiting++;
    } else {
      otherErrs++;
      console.log('  unexpected response:', status, JSON.stringify(body).slice(0, 120));
    }
  }

  console.log(`  confirmed : ${confirmed}`);
  console.log(`  waiting   : ${waiting}`);
  console.log(`  5xx errors: ${serverErrs}`);
  console.log(`  other     : ${otherErrs}`);
  console.log(`  tokens    : ${tokens.size} unique`);

  if (serverErrs > 0)         fail(`${serverErrs} server error(s)`);
  if (confirmed !== PASS_LIMIT) fail(`Expected ${PASS_LIMIT} confirmed, got ${confirmed}`);
  if (waiting   !== TOTAL - PASS_LIMIT) fail(`Expected ${TOTAL - PASS_LIMIT} waiting, got ${waiting}`);
  if (otherErrs > 0)          fail(`${otherErrs} unexpected error(s)`);

  pass(`Exactly ${PASS_LIMIT} confirmed, ${TOTAL - PASS_LIMIT} waiting`);
  pass('Zero duplicate pass_tokens');
  pass('Zero 5xx errors');
}

// ── test 2: ALREADY_REGISTERED ──────────────────────────────

async function testAlreadyRegistered() {
  console.log('\n── Test 2: Duplicate registration returns ALREADY_REGISTERED ──');

  const { status, body } = await post('/api/register', {
    event_id: EVENT_ID,
    name:     'Student 1',
    branch:   BRANCH,
    roll_no:  'TEST0001',  // already registered in test 1
  });

  if (status === 409 && body.code === 'ALREADY_REGISTERED') {
    pass('ALREADY_REGISTERED returned for duplicate roll');
  } else {
    fail(`Expected 409 ALREADY_REGISTERED, got ${status} ${body.code}`);
  }
}

// ── test 3: ROLL_NOT_FOUND ───────────────────────────────────

async function testRollNotFound() {
  console.log('\n── Test 3: ROLL_NOT_FOUND for unknown roll ──────────────────');

  const { status, body } = await post('/api/register', {
    event_id: EVENT_ID,
    name:     'Ghost Student',
    branch:   BRANCH,
    roll_no:  'ZZZNONE',   // not in roll_master
  });

  if (status === 404 && body.code === 'ROLL_NOT_FOUND') {
    pass('ROLL_NOT_FOUND returned for unknown roll');
  } else {
    fail(`Expected 404 ROLL_NOT_FOUND, got ${status} ${body.code}`);
  }
}

// ── test 4: recover lockout after 5 wrong names ──────────────

async function testRecoverLockout() {
  console.log('\n── Test 4: Recover lockout after 5 wrong name attempts ──────');

  const roll = 'TEST0001'; // known registered roll, wrong name used
  let lockedAt = -1;

  for (let i = 1; i <= 6; i++) {
    const { body } = await post('/api/recover', {
      event_id: EVENT_ID,
      roll_no:  roll,
      name:     'Completely Wrong Name ' + i,
    });

    if (body.code === 'RECOVER_LOCKED') {
      lockedAt = i;
      break;
    }
  }

  if (lockedAt === 6) {
    pass('Account locked after 5 wrong name attempts (attempt 6 returned RECOVER_LOCKED)');
  } else if (lockedAt > 0 && lockedAt < 6) {
    fail(`Locked too early at attempt ${lockedAt} (expected 6th)`);
  } else {
    fail('Never received RECOVER_LOCKED after 6 attempts');
  }
}

// ── test 5: NO_MASTER_NAME roll ──────────────────────────────

async function testNoMasterName() {
  console.log('\n── Test 5: NO_MASTER_NAME for roll with no name in master ───');

  // First register NONAME01 (may already be registered from a prior run; handle both)
  await post('/api/register', {
    event_id: EVENT_ID,
    name:     'No Name Student',
    branch:   BRANCH,
    roll_no:  'NONAME01',
  });

  const { status, body } = await post('/api/recover', {
    event_id: EVENT_ID,
    roll_no:  'NONAME01',
    name:     'Anything',
  });

  if (body.code === 'NO_MASTER_NAME') {
    pass('NO_MASTER_NAME returned for roll with no name in master list');
  } else {
    console.log('  response:', status, JSON.stringify(body));
    fail(`Expected NO_MASTER_NAME, got ${body.code}`);
  }
}

// ── run all ─────────────────────────────────────────────────

(async () => {
  console.log(colorize(`\nGoonj Pass — Concurrency Test`, 'yellow'));
  console.log(`  BASE_URL : ${BASE_URL}`);
  console.log(`  EVENT_ID : ${EVENT_ID}`);
  console.log(`  LIMIT    : ${PASS_LIMIT} / ${TOTAL} registrations`);

  try {
    await testConcurrentRegistrations();
    await testAlreadyRegistered();
    await testRollNotFound();
    await testRecoverLockout();
    await testNoMasterName();

    console.log(colorize('\n✓ All tests passed.\n', 'green'));
    process.exit(0);
  } catch (err) {
    console.log(colorize(`\n✗ Test failed: ${err.message}\n`, 'red'));
    process.exit(1);
  }
})();
