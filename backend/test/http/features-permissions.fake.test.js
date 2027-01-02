/**
 * backend/test/http/features-permissions.fake.test.js
 *
 * Exercises the complete SPEC Permission Matrix (403s vs 200/201s), Cache-Control headers
 * on /api/public/site and /api/frames, branch import semantics, ROLL_BRANCH_MISMATCH,
 * branch stats == dashboard totals invariant, Photo Frames max-12 & version bump,
 * Event Photo Drive allow-list + deprecated legacy link preservation, and Homepage 20-revision retention.
 *
 * NOTE: Fake-backed HTTP contract test — NOT database evidence.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { loadEnv } from '../../src/config/env.js';
import { createFakeRepositoriesForContractTestsOnly } from '../fakes/fakeRepositories.js';

const TEST_ENV = loadEnv({
  NODE_ENV: 'test',
  PORT: '4000',
  LOG_LEVEL: 'silent',
  SUPABASE_URL: 'https://example.supabase.co',
  SUPABASE_SERVICE_ROLE_KEY: 'fake_srv_key_test_only_not_a_real_key_012345',
  JWT_SECRET: '0123456789abcdef0123456789abcdef0123456789abcdef',
  ADMIN_COOKIE_NAME: 'goonj_admin',
  CRON_SECRET: 'cron_test_secret_0123456789',
});

const COMMON_PW = 'CommonGate#2026Password';
const SUPER_PW = 'SuperAdmin#2026Password';

describe('SPEC Permission Matrix, CDN Cache Headers & Feature Contracts (F1–F6, fake repositories)', () => {
  let server;
  let baseUrl;
  let repos;

  beforeEach(async () => {
    repos = createFakeRepositoriesForContractTestsOnly({
      commonAdminPassword: COMMON_PW,
      superAdminPassword: SUPER_PW,
      passLimit: 100,
      registrationOpen: true,
    });
    repos.gallery.seedDeprecatedLink({
      title: 'Old 2024 Drive Link',
      url: 'https://drive.google.com/drive/folders/legacy2024',
      sort: 1,
    });

    const app = createApp({ env: TEST_ENV, repositories: repos });
    await new Promise((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        baseUrl = `http://127.0.0.1:${server.address().port}`;
        resolve();
      });
    });
  });

  afterEach(async () => {
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
  });

  async function call(method, path, { body, cookie, headers = {} } = {}) {
    const res = await fetch(`${baseUrl}${path}`, {
      method,
      headers: {
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(cookie ? { Cookie: cookie } : {}),
        ...headers,
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const setCookie = res.headers.get('set-cookie');
    const cookiePair = setCookie ? setCookie.split(';')[0] : null;
    const ct = res.headers.get('content-type') || '';
    const data = ct.includes('application/json') ? await res.json() : await res.text();
    return { status: res.status, data, cookiePair, headers: res.headers };
  }

  it('sets CDN Cache-Control headers on /api/public/site and /api/frames and never leaks roll_master.extra', async () => {
    const siteRes = await call('GET', '/api/public/site');
    expect(siteRes.status).toBe(200);
    expect(siteRes.headers.get('cache-control')).toBe(
      'public, s-maxage=30, stale-while-revalidate=300',
    );
    expect(siteRes.data.ok).toBe(true);

    const framesRes = await call('GET', '/api/frames');
    expect(framesRes.status).toBe(200);
    expect(framesRes.headers.get('cache-control')).toBe(
      'public, s-maxage=60, stale-while-revalidate=300',
    );

    const galRes = await call('GET', '/api/gallery');
    expect(galRes.status).toBe(200);
    // Deprecated legacy link is NOT exposed on public /api/gallery
    expect(galRes.data.items).toEqual([]);
  });

  it('reports missing migration ids on /api/health & 503 DATABASE_SCHEMA_OUTDATED on /api/public/config, and enforces CRON_SECRET when Authorization header is sent', async () => {
    const badCron = await call('GET', '/api/health', {
      headers: { Authorization: 'Bearer wrong_secret' },
    });
    expect(badCron.status).toBe(401);
    expect(badCron.data.code).toBe('INVALID_CRON_SECRET');
    expect(badCron.data.requestId).toBeTruthy();

    const goodCron = await call('GET', '/api/health', {
      headers: { Authorization: `Bearer ${TEST_ENV.CRON_SECRET}` },
    });
    expect(goodCron.status).toBe(200);
    expect(goodCron.data.schema_ok).toBe(true);
    expect(goodCron.data.missing).toEqual([]);

    // Simulate database missing migrations 008 and 009
    repos.__setSchemaBehindIds(['008', '009']);

    const healthBehind = await call('GET', '/api/health');
    expect(healthBehind.status).toBe(200);
    expect(healthBehind.data.ok).toBe(true);
    expect(healthBehind.data.schema_ok).toBe(false);
    expect(healthBehind.data.missing).toEqual(['008', '009']);

    const cfgBehind = await call('GET', '/api/public/config');
    expect(cfgBehind.status).toBe(503);
    expect(cfgBehind.headers.get('cache-control')).toBe('no-store');
    expect(cfgBehind.data.ok).toBe(false);
    expect(cfgBehind.data.code).toBe('DATABASE_SCHEMA_OUTDATED');
    expect(cfgBehind.data.missing).toEqual(['008', '009']);
    expect(cfgBehind.data.requestId).toBeTruthy();

    const regLogin = await call('POST', '/api/admin/login', {
      body: { id: 'ADMIN01', password: COMMON_PW },
    });
    const dashBehind = await call('GET', '/api/admin/dashboard', {
      cookie: regLogin.cookiePair,
    });
    expect(dashBehind.status).toBe(200);
    expect(dashBehind.data.schema.schema_ok).toBe(false);
    expect(dashBehind.data.schema.missing).toEqual(['008', '009']);
    expect(dashBehind.data.schema.migrations.filter((m) => !m.ok).map((m) => m.id)).toEqual([
      '008',
      '009',
    ]);
  });

  it('enforces the F1–F6 Permission Matrix, ROLL_BRANCH_MISMATCH, stats==dashboard totals, frames max-12/replace, Drive allow-list, and 20-revision retention', async () => {
    const regLogin = await call('POST', '/api/admin/login', {
      body: { id: 'ADMIN01', password: COMMON_PW },
    });
    const regCookie = regLogin.cookiePair;

    const superLogin = await call('POST', '/api/admin/login', {
      body: { id: 'SUPER01', password: SUPER_PW },
    });
    const superCookie = superLogin.cookiePair;

    // ── F1: Regular Admin CAN merge-import, view branch students, download template, and view branch stats ──
    const mergeImport = await call('POST', '/api/admin/branches/1/import', {
      cookie: regCookie,
      body: {
        mode: 'merge',
        rows: [
          {
            roll_no: 'CS9001',
            name: 'Synthetic Student A',
            year: 'TE',
            section: 'A',
            extra: { internal_phone: '9999999999' },
          },
          { roll_no: '234567', name: 'Conflict Roll In IT' }, // belongs to branch 2!
        ],
      },
    });
    expect(mergeImport.status).toBe(200);
    expect(mergeImport.data.added).toBe(1);
    expect(mergeImport.data.conflicts).toHaveLength(1);
    expect(mergeImport.data.conflicts[0].roll_no).toBe('234567');

    const tpl = await call('GET', '/api/admin/branches/1/template', { cookie: regCookie });
    expect(tpl.status).toBe(200);
    expect(tpl.data).toContain('roll_no,name,year,section');

    // Regular Admin gets 403 on replace mode, force_move, and clear branch data
    const regReplace = await call('POST', '/api/admin/branches/1/import', {
      cookie: regCookie,
      body: { mode: 'replace', rows: [{ roll_no: 'CS9001', name: 'Synthetic Student A' }] },
    });
    expect(regReplace.status).toBe(403);

    const regForceMove = await call('POST', '/api/admin/branches/1/import', {
      cookie: regCookie,
      body: {
        mode: 'merge',
        force_move: true,
        rows: [{ roll_no: '234567', name: 'Moved Roll' }],
      },
    });
    expect(regForceMove.status).toBe(403);

    const regClearBranch = await call('DELETE', '/api/admin/branches/1/students', {
      cookie: regCookie,
      body: { all: true, confirm: 'DELETE BRANCH DATA' },
    });
    expect(regClearBranch.status).toBe(403);

    // Student selecting wrong branch gets 422 ROLL_BRANCH_MISMATCH
    const mismatch = await call('POST', '/api/register', {
      body: {
        event_id: 1,
        name: 'Synthetic Student A',
        branch: 'Mechanical',
        roll_no: 'CS9001',
      },
    });
    expect(mismatch.status).toBe(422);
    expect(mismatch.data.code).toBe('ROLL_BRANCH_MISMATCH');

    // Student selecting matching branch succeeds, and public responses never expose `extra`
    const okReg = await call('POST', '/api/register', {
      body: {
        event_id: 1,
        name: 'Synthetic Student A',
        branch: 'Computer Science',
        roll_no: 'CS9001',
      },
    });
    expect(okReg.status).toBe(200);
    expect(JSON.stringify(okReg.data)).not.toContain('internal_phone');

    // Mark attended & verify scanner lookup includes year + section
    const scanLookup = await call('POST', '/api/admin/scan', {
      cookie: regCookie,
      body: { action: 'lookup', raw: `GOONJ:${okReg.data.pass_token}` },
    });
    expect(scanLookup.status).toBe(200);
    expect(scanLookup.data.year).toBe('TE');
    expect(scanLookup.data.section).toBe('A');

    await call('POST', '/api/admin/scan', {
      cookie: regCookie,
      body: { action: 'attend', token: okReg.data.pass_token },
    });

    // ── F2: Branch stats totals MUST equal Dashboard counters ──
    const [dashRes, statsRes] = await Promise.all([
      call('GET', '/api/admin/dashboard', { cookie: regCookie }),
      call('GET', '/api/admin/stats/branches', { cookie: regCookie }),
    ]);
    expect(dashRes.status).toBe(200);
    expect(statsRes.status).toBe(200);
    expect(statsRes.data.totals.registered).toBe(dashRes.data.counters.registered);
    expect(statsRes.data.totals.confirmed).toBe(dashRes.data.counters.confirmed);
    expect(statsRes.data.totals.waiting).toBe(dashRes.data.counters.waiting);
    expect(statsRes.data.totals.attended).toBe(dashRes.data.counters.attended);
    expect(statsRes.data.totals.limit).toBe(dashRes.data.counters.limit);

    // Super Admin CAN run a multi-batch session replace while preserving already-registered student's pass AND master row
    // Super Admin gets 422 if calling legacy single-call replace without import_id + expected_rows
    const legacySuperReplace = await call('POST', '/api/admin/branches/1/import', {
      cookie: superCookie,
      body: { mode: 'replace', rows: [{ roll_no: 'CS9001', name: 'Synthetic Student A' }] },
    });
    expect(legacySuperReplace.status).toBe(422);

    // Unknown import_id on finalize -> refused (422) without deleting anything
    const unknownFin = await call('POST', '/api/admin/branches/1/import/finalize', {
      cookie: superCookie,
      body: { import_id: 'imp_unknown_999' },
    });
    expect(unknownFin.status).toBe(422);

    // 1) Abandoned or incomplete session (1 of 2 expected rows uploaded) refuses finalize and destroys nothing:
    const abandonedBatch = await call('POST', '/api/admin/branches/1/import', {
      cookie: superCookie,
      body: {
        mode: 'replace',
        import_id: 'imp_abandoned_session_01',
        expected_rows: 2,
        rows: [{ roll_no: '21E045', name: 'Alphanumeric Roll Student' }],
      },
    });
    expect(abandonedBatch.status).toBe(200);
    expect(abandonedBatch.data.added).toBe(1);

    const incompleteFin = await call('POST', '/api/admin/branches/1/import/finalize', {
      cookie: superCookie,
      body: { import_id: 'imp_abandoned_session_01' },
    });
    expect(incompleteFin.status).toBe(422);
    expect(incompleteFin.data.reason).toBe('IMPORT_SESSION_INCOMPLETE');

    const listBeforeFinalize = await call('GET', '/api/admin/branches/1/students', {
      cookie: superCookie,
    });
    expect(listBeforeFinalize.data.rows.map((r) => r.roll_no)).toContain('123456'); // untouched!

    // 2) Full session replace finalized once: removes unregistered old rows, keeps registered CS9001 in roll_master so recover_pass still works!
    const sessionReplaceId = 'imp_session_finalized_02';
    const superReplaceBatch = await call('POST', '/api/admin/branches/1/import', {
      cookie: superCookie,
      body: {
        mode: 'replace',
        import_id: sessionReplaceId,
        expected_rows: 1,
        rows: [{ roll_no: 'CS9999', name: 'Replacement Master Student' }],
      },
    });
    expect(superReplaceBatch.status).toBe(200);

    const finalized = await call('POST', '/api/admin/branches/1/import/finalize', {
      cookie: superCookie,
      body: { import_id: sessionReplaceId },
    });
    expect(finalized.status).toBe(200);
    expect(finalized.data.kept_registered).toBe(1); // CS9001 kept!

    // Second finalize call is a safe idempotent no-op
    const finalizedAgain = await call('POST', '/api/admin/branches/1/import/finalize', {
      cookie: superCookie,
      body: { import_id: sessionReplaceId },
    });
    expect(finalizedAgain.status).toBe(200);
    expect(finalizedAgain.data.already_finalized).toBe(true);
    expect(finalizedAgain.data.removed).toBe(0);

    const stillValidPass = await call('POST', '/api/status', {
      body: { token: okReg.data.pass_token },
    });
    expect(stillValidPass.status).toBe(200);
    expect(stillValidPass.data.status).toBe('confirmed');

    // Recover pass for CS9001 STILL succeeds after replace because registered master row was preserved!
    const recoverAfterReplace = await call('POST', '/api/recover', {
      body: { event_id: 1, roll_no: 'CS9001', name: 'Synthetic Student A' },
    });
    expect(recoverAfterReplace.status).toBe(200);
    expect(recoverAfterReplace.data.pass_token).toBe(okReg.data.pass_token);

    // Bug 3: Roll Master rejects creating rows without a branch_id and filters by branch_id
    const missingBranchRoll = await call('POST', '/api/admin/roll-master', {
      cookie: regCookie,
      body: { roll_no: 'NOBR01', name: 'Missing Branch' },
    });
    expect(missingBranchRoll.status).toBe(422);
    expect(missingBranchRoll.data.requestId).toBeTruthy();

    const addBranchedRoll = await call('POST', '/api/admin/roll-master', {
      cookie: regCookie,
      body: { roll_no: 'ME21E09', name: 'Mechanical Student', branch_id: 3 },
    });
    expect(addBranchedRoll.status).toBe(201);

    const filteredRm = await call('GET', '/api/admin/roll-master?branch_id=3', {
      cookie: regCookie,
    });
    expect(filteredRm.status).toBe(200);
    expect(filteredRm.data.rows.every((r) => r.branch_id === 3)).toBe(true);
    expect(filteredRm.data.rows.map((r) => r.roll_no)).toContain('ME21E09');

    // ── F4: Photo Frames — Regular Admin gets 403 on ALL verbs; Super Admin manages frames (max 12, replace bumps version) ──
    for (const reqPromise of [
      call('GET', '/api/admin/frames', { cookie: regCookie }),
      call('POST', '/api/admin/frames', { cookie: regCookie, body: { name: 'Forbidden Frame' } }),
      call('PUT', '/api/admin/frames/1', { cookie: regCookie, body: { name: 'Forbidden' } }),
      call('PATCH', '/api/admin/frames', { cookie: regCookie, body: { id: 1, active: false } }),
      call('DELETE', '/api/admin/frames', {
        cookie: regCookie,
        body: { id: 1, confirm: 'DELETE FRAME' },
      }),
    ]) {
      const r = await reqPromise;
      expect(r.status).toBe(403);
    }

    const f1 = await call('POST', '/api/admin/frames', {
      cookie: superCookie,
      body: { name: 'Neon Frame' },
    });
    expect(f1.status).toBe(201);
    expect(f1.data.frame.version).toBe(1);

    const replaced = await call('PUT', `/api/admin/frames/${f1.data.frame.id}`, {
      cookie: superCookie,
      body: { mime_type: 'image/webp' },
    });
    expect(replaced.status).toBe(200);
    expect(replaced.data.frame.version).toBe(2);
    expect(replaced.data.frame.frame_url).toContain('?v=2');

    // Fill up to 12 frames and verify 13th returns 409 MAX_FRAMES_REACHED
    for (let i = 2; i <= 12; i += 1) {
      const created = await call('POST', '/api/admin/frames', {
        cookie: superCookie,
        body: { name: `Frame ${i}` },
      });
      expect(created.status).toBe(201);
    }
    const overLimit = await call('POST', '/api/admin/frames', {
      cookie: superCookie,
      body: { name: 'Frame 13' },
    });
    expect(overLimit.status).toBe(409);
    expect(overLimit.data.code).toBe('MAX_FRAMES_REACHED');

    // ── F5: Event Photo Drive — Regular Admin allowed; deprecated links surfaced; non-Drive host rejected ──
    const driveGet = await call('GET', '/api/admin/drive', { cookie: regCookie });
    expect(driveGet.status).toBe(200);
    expect(driveGet.data.deprecated_links).toHaveLength(1);
    expect(driveGet.data.deprecated_links[0].title).toBe('Old 2024 Drive Link');

    const badDrive = await call('PUT', '/api/admin/drive', {
      cookie: regCookie,
      body: {
        upload_drive_url: 'https://evil.example/drive.google.com',
        main_drive_url: null,
      },
    });
    expect(badDrive.status).toBe(422);

    const okDrive = await call('PUT', '/api/admin/drive', {
      cookie: regCookie,
      body: {
        upload_drive_url: 'https://drive.google.com/drive/folders/upload123',
        main_drive_url: 'https://drive.google.com/drive/folders/official456',
      },
    });
    expect(okDrive.status).toBe(200);

    // ── F6: Homepage — Regular Admin can publish & list revisions; Revert & Reset require Super Admin; max 20 revisions kept ──
    for (let v = 1; v <= 22; v += 1) {
      const pub = await call('PUT', '/api/admin/site', {
        cookie: regCookie,
        body: {
          hero: { title: `Goonj Edition ${v}`, subtitle: 'Live Test', buttonLabel: 'Get Pass' },
          announcements: [{ text: `Gate update ${v}`, pinned: true, active: true }],
        },
      });
      expect(pub.status).toBe(200);
    }

    const revs = await call('GET', '/api/admin/site/revisions', { cookie: regCookie });
    expect(revs.status).toBe(200);
    expect(revs.data.revisions).toHaveLength(20); // retains newest 20 (versions 3..22)
    expect(revs.data.revisions[0].version).toBe(22);

    // Regular Admin gets 403 on revert and reset
    const regRevert = await call('POST', '/api/admin/site/revert', {
      cookie: regCookie,
      body: { version: 10 },
    });
    expect(regRevert.status).toBe(403);

    const regReset = await call('POST', '/api/admin/site/reset', {
      cookie: regCookie,
      body: { confirm: 'RESET HOMEPAGE' },
    });
    expect(regReset.status).toBe(403);

    // Super Admin can revert and reset
    const superRevert = await call('POST', '/api/admin/site/revert', {
      cookie: superCookie,
      body: { version: 10 },
    });
    expect(superRevert.status).toBe(200);
    expect(superRevert.data.version).toBe(23);

    const liveAfterRevert = await call('GET', '/api/public/site');
    expect(liveAfterRevert.data.content.hero.title).toBe('Goonj Edition 10');

    const superReset = await call('POST', '/api/admin/site/reset', {
      cookie: superCookie,
      body: { confirm: 'RESET HOMEPAGE' },
    });
    expect(superReset.status).toBe(200);

    // Verify writes were audit-logged
    const logs = await call('GET', '/api/admin/logs', { cookie: superCookie });
    const actions = logs.data.rows.map((r) => r.action);
    expect(actions).toEqual(
      expect.arrayContaining([
        'IMPORT_BRANCH_ROLLS',
        'ADD_PHOTO_FRAME',
        'REPLACE_PHOTO_FRAME',
        'UPDATE_EVENT_PHOTO_DRIVE',
        'PUBLISH_SITE_CONTENT',
        'REVERT_SITE_CONTENT',
        'RESET_SITE_CONTENT',
      ]),
    );
  });
});
