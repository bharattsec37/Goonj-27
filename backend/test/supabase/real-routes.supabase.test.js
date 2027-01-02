/**
 * backend/test/supabase/real-routes.supabase.test.js
 *
 * STEP 0.4 & FULL REAL-DB REGRESSION SUITE:
 * Boots the REAL Express app (`routes -> services -> repositories -> Supabase`) with ZERO fakes
 * against the configured DEV Supabase project (`ALLOW_DESTRUCTIVE_TESTS=yes` + `DEV_PROJECT_URL`).
 *
 * Uses an isolated temporary active event (`SYNTH_INTEGRATION_EVENT`) and synthetic branches
 * (`SYNTH_BRANCH_*`) and restores the pre-existing active event in `afterAll`, so existing dev
 * data in event 1 is never modified or deleted.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { assertDestructiveAllowed } from '../../scripts/lib/destructiveGuard.js';
import { createApp } from '../../src/app.js';
import { loadEnv } from '../../src/config/env.js';
import { signSession } from '../../src/lib/tokens.js';
import { createDb, createRepositories } from '../../src/repositories/index.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const envFile = path.resolve(__dirname, '..', '..', '.env');
if (fs.existsSync(envFile) && typeof process.loadEnvFile === 'function') {
  process.loadEnvFile(envFile);
}

const targetUrl = process.env.TEST_SUPABASE_URL || process.env.SUPABASE_URL;
const serviceKey =
  process.env.TEST_SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
const ready = Boolean(
  targetUrl && serviceKey && process.env.JWT_SECRET && process.env.ALLOW_DESTRUCTIVE_TESTS === 'yes',
);

const describeReal = ready ? describe : describe.skip;

describeReal('Real Routes -> Services -> Repositories Integration (Dev Supabase, NO fakes)', () => {
  let env;
  let db;
  let repos;
  let server;
  let baseUrl;
  let superCookie;
  let regularCookie;

  let previousActiveEventId = null;
  let synthEvent = null;
  let synthBranch1 = null;
  let synthBranch2 = null;
  const createdFrameIds = [];
  const createdGalleryIds = [];
  const createdTempAdmins = [];
  const restoredEventIds = [];

  async function ensureTestAdminCookie(isSuper) {
    const allAdmins = await repos.admins.list();
    let target = allAdmins.find((a) => a.active && Boolean(a.is_super) === isSuper);
    if (!target) {
      const tempId = isSuper ? 'SYNTHSUP01' : 'SYNTHADM01';
      await db.from('admins').upsert(
        {
          id: tempId,
          name: isSuper ? 'Synthetic Super Admin' : 'Synthetic Gate Admin',
          is_super: isSuper,
          active: true,
        },
        { onConflict: 'id' },
      );
      createdTempAdmins.push(tempId);
      target = { id: tempId, is_super: isSuper };
    }
    const verKey = isSuper ? 'super_pwd_version' : 'admin_pwd_version';
    const rawVer = await repos.settings.get(verKey);
    const pv = Number.parseInt(rawVer ?? '1', 10) || 1;
    const token = await signSession(env.JWT_SECRET, {
      id: target.id,
      role: isSuper ? 'super' : 'admin',
      pv,
    });
    return `${env.ADMIN_COOKIE_NAME}=${token}`;
  }

  async function call(method, routePath, { body, cookie = superCookie } = {}) {
    const res = await fetch(`${baseUrl}${routePath}`, {
      method,
      headers: {
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(cookie ? { Cookie: cookie } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const ct = res.headers.get('content-type') || '';
    const data = ct.includes('application/json') ? await res.json() : await res.text();
    return { status: res.status, data, headers: res.headers };
  }

  beforeAll(async () => {
    assertDestructiveAllowed({ targetUrl });
    env = loadEnv({
      ...process.env,
      NODE_ENV: 'test',
      LOG_LEVEL: 'silent',
      SUPABASE_URL: targetUrl,
      SUPABASE_SERVICE_ROLE_KEY: serviceKey,
    });
    db = createDb(env);
    repos = createRepositories(db, env);
    const app = createApp({ env, repositories: repos });

    await new Promise((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        baseUrl = `http://127.0.0.1:${server.address().port}`;
        resolve();
      });
    });

    superCookie = await ensureTestAdminCookie(true);
    regularCookie = await ensureTestAdminCookie(false);

    // Temporarily switch active event to an isolated synthetic event so existing dev event rows remain untouched
    const currentActive = await repos.events.getActive();
    if (currentActive) {
      previousActiveEventId = currentActive.id;
      await db.from('events').update({ is_active: false }).eq('id', previousActiveEventId);
    }

    const { data: insertedEvt, error: evtErr } = await db
      .from('events')
      .insert({
        name: 'SYNTH_INTEGRATION_EVENT',
        event_date: '2027-03-15',
        venue: 'Synthetic Test Auditorium',
        pass_limit: 50,
        registration_open: true,
        is_active: true,
      })
      .select('*')
      .single();
    if (evtErr) throw new Error(`Could not insert synthetic event: ${evtErr.message}`);
    synthEvent = insertedEvt;

    // Create two isolated synthetic branches via the real HTTP route
    const b1Res = await call('POST', '/api/admin/branches', {
      body: { name: `SYNTH_BRANCH_A_${Date.now()}` },
    });
    expect(b1Res.status).toBe(201);
    const b2Res = await call('POST', '/api/admin/branches', {
      body: { name: `SYNTH_BRANCH_B_${Date.now()}` },
    });
    expect(b2Res.status).toBe(201);

    const allBranches = (await call('GET', '/api/admin/branches')).data.branches;
    synthBranch1 = allBranches.find((b) => b.id === b1Res.data.id);
    synthBranch2 = allBranches.find((b) => b.id === b2Res.data.id);
  }, 40_000);

  afterAll(async () => {
    try {
      if (db && restoredEventIds.length > 0) {
        for (const eid of restoredEventIds) {
          await db.from('import_sessions').delete().eq('event_id', eid);
          await db.from('site_content_revisions').delete().eq('event_id', eid);
          await db.from('site_content').delete().eq('event_id', eid);
          await db.from('recover_attempts').delete().eq('event_id', eid);
          await db.from('registrations').delete().eq('event_id', eid);
          await db.from('roll_master').delete().eq('event_id', eid);
          await db.from('events').delete().eq('id', eid);
        }
      }
      if (db && synthEvent) {
        await db.from('import_sessions').delete().eq('event_id', synthEvent.id);
        await db.from('site_content_revisions').delete().eq('event_id', synthEvent.id);
        await db.from('site_content').delete().eq('event_id', synthEvent.id);
        await db.from('recover_attempts').delete().eq('event_id', synthEvent.id);
        await db.from('registrations').delete().eq('event_id', synthEvent.id);
        await db.from('roll_master').delete().eq('event_id', synthEvent.id);
        await db.from('events').delete().eq('id', synthEvent.id);
      }
      if (db && previousActiveEventId) {
        await db.from('events').update({ is_active: true }).eq('id', previousActiveEventId);
      }
      if (db && synthBranch1) {
        await db.from('branches').delete().eq('id', synthBranch1.id);
      }
      if (db && synthBranch2) {
        await db.from('branches').delete().eq('id', synthBranch2.id);
      }
      if (db && createdFrameIds.length > 0) {
        await db.from('photo_frames').delete().in('id', createdFrameIds);
      }
      if (db && createdGalleryIds.length > 0) {
        await db.from('gallery_items').delete().in('id', createdGalleryIds);
      }
      if (db) {
        await db.from('gallery_items').delete().like('title', 'SYNTH %');
      }
      if (db && createdTempAdmins.length > 0) {
        await db.from('admins').delete().in('id', createdTempAdmins);
      }
    } finally {
      if (server) {
        await new Promise((resolve) => server.close(resolve));
      }
    }
  }, 40_000);

  it('verifies schema_ok on /api/health, enforces Super vs Regular Admin 403 matrix, and proves /api/admin/stats/branches totals equal /api/admin/dashboard counters', async () => {
    const health = await call('GET', '/api/health', { cookie: null });
    expect(health.status).toBe(200);
    expect(health.data.ok).toBe(true);
    expect(health.data.schema_ok).toBe(true);

    // Regular Admin 403 permission matrix against real DB
    const regFrames = await call('GET', '/api/admin/frames', { cookie: regularCookie });
    expect(regFrames.status).toBe(403);
    expect(regFrames.data.requestId).toBeTruthy();

    const regReplace = await call('POST', `/api/admin/branches/${synthBranch1.id}/import`, {
      cookie: regularCookie,
      body: { mode: 'replace', rows: [{ roll_no: 'SYN001', name: 'Forbidden Replace' }] },
    });
    expect(regReplace.status).toBe(403);

    const [dash, stats] = await Promise.all([
      call('GET', '/api/admin/dashboard', { cookie: regularCookie }),
      call('GET', '/api/admin/stats/branches', { cookie: regularCookie }),
    ]);
    expect(dash.status).toBe(200);
    expect(dash.data.schema.schema_ok).toBe(true);
    expect(stats.status).toBe(200);
    expect(stats.data.totals).toMatchObject({
      registered: dash.data.counters.registered,
      confirmed: dash.data.counters.confirmed,
      waiting: dash.data.counters.waiting,
      attended: dash.data.counters.attended,
    });
  }, 25_000);

  it('exercises 65-row branch import (21E045 accepted, 1.23E+11 rejected), student register/duplicate/not-found/branch-mismatch/waiting/approve/recover, 1,200-row 3-batch session replace preserving registered master rows, Roll Master CRUD, single MARK_ATTENDED audit row, and CSV/DOCX exports', async () => {
    // 1. 65 valid synthetic rows (including 21E045 & formula-prefixed name) + 1 scientific-notation row
    const rows65PlusInvalid = [
      ...Array.from({ length: 65 }, (_, idx) => {
        const n = idx + 1;
        const roll = n === 45 ? '21E045' : `SYN65${String(n).padStart(3, '0')}`;
        return {
          roll_no: roll,
          name: n === 1 ? '=CMD("Synth Student 1")' : `Synthetic Student ${n}`,
          year: 'TE',
          section: 'A',
        };
      }),
      { roll_no: '1.23E+11', name: 'Excel Scientific Notation Victim', year: 'FE', section: 'A' },
    ];

    const imp65 = await call('POST', `/api/admin/branches/${synthBranch1.id}/import`, {
      cookie: regularCookie,
      body: { mode: 'merge', rows: rows65PlusInvalid },
    });
    expect(imp65.status).toBe(200);
    expect(imp65.data.added).toBe(65);
    expect(imp65.data.invalid).toHaveLength(1);
    expect(imp65.data.invalid[0].roll_no).toBe('1.23E+11');

    // 2. Student registration edge cases: not-found, branch-mismatch, confirmed, duplicate, waiting + approve
    const notFoundReg = await call('POST', '/api/register', {
      cookie: null,
      body: {
        event_id: synthEvent.id,
        name: 'Unknown Roll',
        branch: synthBranch1.name,
        roll_no: 'ZZZ9999',
      },
    });
    expect(notFoundReg.status).toBe(404);
    expect(notFoundReg.data.code).toBe('ROLL_NOT_FOUND');

    const mismatchReg = await call('POST', '/api/register', {
      cookie: null,
      body: {
        event_id: synthEvent.id,
        name: 'Synthetic Student 45',
        branch: synthBranch2.name,
        roll_no: '21E045',
      },
    });
    expect(mismatchReg.status).toBe(422);
    expect(mismatchReg.data.code).toBe('ROLL_BRANCH_MISMATCH');

    // Set pass_limit = 1 temporarily to exercise confirmed (1st) -> waiting (2nd) -> approve_waiting
    await db.from('events').update({ pass_limit: 1 }).eq('id', synthEvent.id);

    const reg1 = await call('POST', '/api/register', {
      cookie: null,
      body: {
        event_id: synthEvent.id,
        name: '=CMD("Synth Student 1")',
        branch: synthBranch1.name,
        roll_no: 'SYN65001',
      },
    });
    expect(reg1.status).toBe(200);
    expect(reg1.data.status).toBe('confirmed');

    const dupReg = await call('POST', '/api/register', {
      cookie: null,
      body: {
        event_id: synthEvent.id,
        name: '=CMD("Synth Student 1")',
        branch: synthBranch1.name,
        roll_no: 'SYN65001',
      },
    });
    expect(dupReg.status).toBe(409);
    expect(dupReg.data.code).toBe('ALREADY_REGISTERED');

    const reg21E = await call('POST', '/api/register', {
      cookie: null,
      body: {
        event_id: synthEvent.id,
        name: 'Synthetic Student 45',
        branch: synthBranch1.name,
        roll_no: '21E045',
      },
    });
    expect(reg21E.status).toBe(200);
    expect(reg21E.data.status).toBe('waiting');

    const waitList = await call('GET', '/api/admin/qr', { cookie: regularCookie });
    expect(waitList.data.total).toBe(1);
    const approveRes = await call('POST', '/api/admin/qr', {
      cookie: regularCookie,
      body: { reg_id: waitList.data.rows[0].id },
    });
    expect(approveRes.status).toBe(200);

    // 3. Conflict preview against synthBranch2
    const previewConf = await call(
      'POST',
      `/api/admin/branches/${synthBranch2.id}/preview-conflicts`,
      { body: { rolls: ['21E045', 'SYN65002', 'SYNNEW999'] } },
    );
    expect(previewConf.status).toBe(200);
    expect(previewConf.data.conflict_rolls).toBe(2);
    expect(previewConf.data.conflict_registrations).toBe(1);

    // 4. 1,200-row 3-batch session replace on synthBranch1 (unknown id refused, failed 3rd batch refused, double finalize no-op, omitting SYN65001 & 21E045 -> both MUST be kept!)
    const unknownFin = await call('POST', `/api/admin/branches/${synthBranch1.id}/import/finalize`, {
      body: { import_id: `imp_unknown_${Date.now()}` },
    });
    expect(unknownFin.status).toBe(422);

    const importId = `imp_real_${Date.now()}`;
    const rows1200 = Array.from({ length: 1200 }, (_, idx) => ({
      roll_no: `SYNB${String(idx + 1).padStart(4, '0')}`,
      name: `Batch Student ${idx + 1}`,
      year: 'SE',
      section: 'B',
    }));

    for (const start of [0, 500]) {
      const batchRes = await call('POST', `/api/admin/branches/${synthBranch1.id}/import`, {
        body: {
          mode: 'replace',
          import_id: importId,
          expected_rows: 1200,
          rows: rows1200.slice(start, start + 500),
        },
      });
      expect(batchRes.status).toBe(200);
    }

    // Premature finalize before 3rd batch -> refused!
    const prematureFin = await call(
      'POST',
      `/api/admin/branches/${synthBranch1.id}/import/finalize`,
      { body: { import_id: importId } },
    );
    expect(prematureFin.status).toBe(422);
    expect(prematureFin.data.reason).toBe('IMPORT_SESSION_INCOMPLETE');

    // Upload 3rd batch -> finalize succeeds
    const batch3Res = await call('POST', `/api/admin/branches/${synthBranch1.id}/import`, {
      body: {
        mode: 'replace',
        import_id: importId,
        expected_rows: 1200,
        rows: rows1200.slice(1000, 1200),
      },
    });
    expect(batch3Res.status).toBe(200);

    const finRes = await call('POST', `/api/admin/branches/${synthBranch1.id}/import/finalize`, {
      body: { import_id: importId },
    });
    expect(finRes.status).toBe(200);
    expect(finRes.data.removed).toBe(63); // 65 - 2 registered
    expect(finRes.data.kept_registered).toBe(2); // SYN65001 & 21E045 kept!

    // Double finalize -> idempotent no-op
    const finAgain = await call('POST', `/api/admin/branches/${synthBranch1.id}/import/finalize`, {
      body: { import_id: importId },
    });
    expect(finAgain.status).toBe(200);
    expect(finAgain.data.already_finalized).toBe(true);
    expect(finAgain.data.removed).toBe(0);

    // 5. recover_pass for 21E045 STILL succeeds after replace!
    const recRes = await call('POST', '/api/recover', {
      cookie: null,
      body: {
        event_id: synthEvent.id,
        roll_no: '21E045',
        name: 'Synthetic Student 45',
      },
    });
    expect(recRes.status).toBe(200);
    expect(recRes.data.pass_token).toBe(reg21E.data.pass_token);

    // 6. Roll Master CRUD with branch_id filter
    const rmAdd = await call('POST', '/api/admin/roll-master', {
      cookie: regularCookie,
      body: {
        roll_no: 'SYNRM001',
        name: 'Roll Master Direct Add',
        branch_id: synthBranch2.id,
        event_id: synthEvent.id,
      },
    });
    expect(rmAdd.status).toBe(201);

    const rmList = await call(
      'GET',
      `/api/admin/roll-master?branch_id=${synthBranch2.id}&q=SYNRM001`,
      { cookie: regularCookie },
    );
    expect(rmList.status).toBe(200);
    expect(rmList.data.total).toBe(1);
    expect(rmList.data.rows[0].branch_name).toBe(synthBranch2.name);

    const rmDel = await call('DELETE', '/api/admin/roll-master', {
      cookie: regularCookie,
      body: {
        roll_no: 'SYNRM001',
        branch_id: synthBranch2.id,
        event_id: synthEvent.id,
      },
    });
    expect(rmDel.status).toBe(200);

    // 7. Scanner lookup -> attend -> EXACTLY ONE MARK_ATTENDED audit row -> repeat ALREADY_ENTERED
    const lookupRes = await call('POST', '/api/admin/scan', {
      cookie: regularCookie,
      body: { action: 'lookup', raw: `GOONJ:${reg21E.data.pass_token}` },
    });
    expect(lookupRes.status).toBe(200);
    expect(lookupRes.data.roll_no).toBe('21E045');

    const attendRes = await call('POST', '/api/admin/scan', {
      cookie: regularCookie,
      body: { action: 'attend', token: reg21E.data.pass_token },
    });
    expect(attendRes.status).toBe(200);

    const repeatAttend = await call('POST', '/api/admin/scan', {
      cookie: regularCookie,
      body: { action: 'attend', token: reg21E.data.pass_token },
    });
    expect(repeatAttend.status).toBe(409);
    expect(repeatAttend.data.code).toBe('ALREADY_ENTERED');

    const tokenPrefix = `${reg21E.data.pass_token.slice(0, 8)}...`;
    const { count: attendAuditCount } = await db
      .from('audit_log')
      .select('id', { head: true, count: 'exact' })
      .eq('action', 'MARK_ATTENDED')
      .contains('detail', { token: tokenPrefix, roll_no: '21E045' });
    expect(attendAuditCount).toBe(1);

    // 8. Students list + CSV (formula escaped!) + DOCX export + stats == dashboard totals
    const stuList = await call('GET', '/api/admin/students?type=registered&q=SYN65001');
    expect(stuList.status).toBe(200);
    expect(stuList.data.total).toBe(1);

    const csvExp = await call('GET', '/api/admin/export?type=registered&format=csv');
    expect(csvExp.status).toBe(200);
    expect(csvExp.data).toContain("'=CMD");

    const docxExp = await fetch(`${baseUrl}/api/admin/export?type=attended&format=docx`, {
      headers: { Cookie: superCookie },
    });
    expect(docxExp.status).toBe(200);
    expect((await docxExp.arrayBuffer()).byteLength).toBeGreaterThan(1000);

    const [dashAfter, statsAfter] = await Promise.all([
      call('GET', '/api/admin/dashboard'),
      call('GET', '/api/admin/stats/branches'),
    ]);
    expect(statsAfter.data.totals.registered).toBe(dashAfter.data.counters.registered);
    expect(statsAfter.data.totals.attended).toBe(dashAfter.data.counters.attended);
  }, 60_000);

  it('exercises real Photo Frames, Gallery photo lifecycle, Event Photo Drive, Homepage publish/revert/reset, and Backup JSON v2 end to end', async () => {
    // 1. Photo frames
    const frameCreated = await call('POST', '/api/admin/frames', {
      body: { name: 'SYNTH Story Frame 9x16', mime_type: 'image/webp' },
    });
    expect(frameCreated.status).toBe(201);
    const frameId = frameCreated.data.frame.id;
    createdFrameIds.push(frameId);

    const frameReplaced = await call('PUT', `/api/admin/frames/${frameId}`, {
      body: { mime_type: 'image/webp' },
    });
    expect(frameReplaced.status).toBe(200);
    expect(frameReplaced.data.frame.version).toBe(2);

    const publicFrames = await call('GET', '/api/frames', { cookie: null });
    expect(publicFrames.status).toBe(200);
    expect(publicFrames.data.frames.some((f) => f.id === frameId)).toBe(true);

    const frameDeleted = await call('DELETE', '/api/admin/frames', {
      body: { id: frameId, confirm: 'DELETE FRAME' },
    });
    expect(frameDeleted.status).toBe(200);

    // 2. Gallery photo signed-URL request + show_on_homepage toggle + delete
    const galCreated = await call('POST', '/api/admin/gallery', {
      cookie: regularCookie,
      body: {
        kind: 'photo',
        thumb_name: 'thumb_synth.webp',
        full_name: 'full_synth.webp',
        title: 'SYNTH Stage Highlight',
        sort: 1,
      },
    });
    expect(galCreated.status).toBe(201);
    const galId = galCreated.data.id;
    expect(galId).toBeTruthy();
    createdGalleryIds.push(galId);

    const galToggled = await call('PATCH', '/api/admin/gallery', {
      cookie: regularCookie,
      body: { id: galId, show_on_homepage: true },
    });
    expect(galToggled.status).toBe(200);

    const galDeleted = await call('DELETE', '/api/admin/gallery', {
      cookie: regularCookie,
      body: { id: galId },
    });
    expect(galDeleted.status).toBe(200);

    // 3. Event Photo Drive links (configured vs null Coming Soon)
    const drivePut = await call('PUT', '/api/admin/drive', {
      cookie: regularCookie,
      body: {
        upload_drive_url: 'https://drive.google.com/drive/folders/synth-upload',
        main_drive_url: null,
      },
    });
    expect(drivePut.status).toBe(200);
    expect(drivePut.data.upload_drive_url).toBe(
      'https://drive.google.com/drive/folders/synth-upload',
    );
    expect(drivePut.data.main_drive_url).toBeNull();

    // 4. Homepage publish (v1, v2) -> revert (v3) -> reset (v4)
    const pub1 = await call('PUT', '/api/admin/site', {
      cookie: regularCookie,
      body: {
        hero: { title: 'Synthetic Fest v1', subtitle: '9:16 Ready', buttonLabel: 'Register' },
        announcements: [{ text: 'Gates open', pinned: true, active: true }],
      },
    });
    expect(pub1.status).toBe(200);

    const pub2 = await call('PUT', '/api/admin/site', {
      cookie: regularCookie,
      body: {
        hero: { title: 'Synthetic Fest v2', subtitle: 'Updated', buttonLabel: 'Register' },
      },
    });
    expect(pub2.status).toBe(200);

    const reverted = await call('POST', '/api/admin/site/revert', {
      body: { version: pub1.data.version },
    });
    expect(reverted.status).toBe(200);

    const pubSite = await call('GET', '/api/public/site', { cookie: null });
    expect(pubSite.status).toBe(200);
    expect(pubSite.data.content.hero.title).toBe('Synthetic Fest v1');
    expect(Array.isArray(pubSite.data.branches)).toBe(true);

    const resetRes = await call('POST', '/api/admin/site/reset', {
      body: { confirm: 'RESET HOMEPAGE' },
    });
    expect(resetRes.status).toBe(200);

    // 5. Backup JSON v2 + End-to-End Restore verification
    const backupRes = await call('GET', `/api/admin/backup?event_id=${synthEvent.id}`);
    expect(backupRes.status).toBe(200);
    expect(backupRes.data.schema_version).toBe(2);
    expect(backupRes.data.event.id).toBe(synthEvent.id);
    expect(backupRes.data.roll_master.length).toBe(1202);
    expect(backupRes.data.registrations.length).toBe(2);

    const tmpFile = path.join(os.tmpdir(), `goonj-synth-backup-${Date.now()}.json`);
    try {
      // Remove source synthetic registrations first so globally-unique pass_tokens can be restored cleanly into the same dev DB
      await db.from('registrations').delete().eq('event_id', synthEvent.id);
      fs.writeFileSync(tmpFile, JSON.stringify(backupRes.data), 'utf8');

      const restoreScript = path.resolve(__dirname, '..', '..', 'scripts', 'restore-backup.mjs');
      const out = execFileSync(
        process.execPath,
        [restoreScript, '--file', tmpFile, '--confirm-restore'],
        { encoding: 'utf8', env: { ...process.env } },
      );
      expect(out).toMatch(/Restored event "SYNTH_INTEGRATION_EVENT"/);

      const idMatch = out.match(/new event_id=(\d+)/);
      expect(idMatch).toBeTruthy();
      const restoredId = Number(idMatch[1]);
      restoredEventIds.push(restoredId);

      const [{ count: rmCnt }, { count: regCnt }] = await Promise.all([
        db.from('roll_master').select('*', { head: true, count: 'exact' }).eq('event_id', restoredId),
        db.from('registrations').select('*', { head: true, count: 'exact' }).eq('event_id', restoredId),
      ]);
      expect(rmCnt).toBe(1202);
      expect(regCnt).toBe(2);

      // Switch active event back to synthEvent so subsequent tests target synthEvent cleanly
      await db.from('events').update({ is_active: false }).eq('id', restoredId);
      await db.from('events').update({ is_active: true }).eq('id', synthEvent.id);
    } finally {
      if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
    }
  }, 45_000);

  it('Task 4 Real-DB Replace verification: (a) refuses finalize & deletes 0 rows when file has invalid rows or cross-branch conflicts without force_move, and (b) succeeds on a valid 1,200-row file in 3 batches', async () => {
    // Prepare isolated branch B roll so cross-branch conflict can be tested cleanly
    const seedB = await call('POST', `/api/admin/branches/${synthBranch2.id}/import`, {
      body: {
        mode: 'merge',
        rows: [{ roll_no: 'BR2CONF01', name: 'Branch B Existing Student', year: 'TE', section: 'A' }],
      },
    });
    expect(seedB.status).toBe(200);

    const { count: beforeCountA } = await db
      .from('roll_master')
      .select('*', { head: true, count: 'exact' })
      .eq('event_id', synthEvent.id)
      .eq('branch_id', synthBranch1.id);
    expect(beforeCountA).toBe(1202);

    // (a1) File with 4 valid rows + 1 invalid row (1.23E+11) -> expected_rows = 5, rows_tagged = 4 -> finalize REFUSES, 0 deleted!
    const badFileSession = `imp_inv_${Date.now()}`;
    const impInvalid = await call('POST', `/api/admin/branches/${synthBranch1.id}/import`, {
      body: {
        mode: 'replace',
        import_id: badFileSession,
        expected_rows: 5,
        force_move: false,
        rows: [
          { roll_no: 'RPINV01', name: 'Valid Row 1', year: 'SE', section: 'A' },
          { roll_no: 'RPINV02', name: 'Valid Row 2', year: 'SE', section: 'A' },
          { roll_no: 'RPINV03', name: 'Valid Row 3', year: 'SE', section: 'A' },
          { roll_no: 'RPINV04', name: 'Valid Row 4', year: 'SE', section: 'A' },
          { roll_no: '1.23E+11', name: 'Invalid Scientific Row', year: 'SE', section: 'A' },
        ],
      },
    });
    expect(impInvalid.status).toBe(200);
    expect(impInvalid.data.rows_tagged).toBe(4);
    expect(impInvalid.data.invalid).toHaveLength(1);

    const finInvalid = await call('POST', `/api/admin/branches/${synthBranch1.id}/import/finalize`, {
      body: { import_id: badFileSession },
    });
    expect(finInvalid.status).toBe(422);
    expect(finInvalid.data.code).toBe('VALIDATION_ERROR');
    expect(finInvalid.data.reason).toBe('IMPORT_SESSION_INCOMPLETE');
    expect(finInvalid.data.expected_rows).toBe(5);
    expect(finInvalid.data.rows_tagged).toBe(4);

    const { count: afterInvalidCountA } = await db
      .from('roll_master')
      .select('*', { head: true, count: 'exact' })
      .eq('event_id', synthEvent.id)
      .eq('branch_id', synthBranch1.id);
    // 1202 original + 4 newly merged valid rows = 1206 (ZERO old rows deleted!)
    expect(afterInvalidCountA).toBe(1206);

    // (a2) File with 4 valid rows + 1 cross-branch conflict (BR2CONF01 in synthBranch2) WITHOUT force_move -> expected_rows = 5, rows_tagged = 4 -> finalize REFUSES, 0 deleted!
    const conflictSession = `imp_cnf_${Date.now()}`;
    const impConflict = await call('POST', `/api/admin/branches/${synthBranch1.id}/import`, {
      body: {
        mode: 'replace',
        import_id: conflictSession,
        expected_rows: 5,
        force_move: false,
        rows: [
          { roll_no: 'RPCNF01', name: 'Valid Row A', year: 'TE', section: 'B' },
          { roll_no: 'RPCNF02', name: 'Valid Row B', year: 'TE', section: 'B' },
          { roll_no: 'RPCNF03', name: 'Valid Row C', year: 'TE', section: 'B' },
          { roll_no: 'RPCNF04', name: 'Valid Row D', year: 'TE', section: 'B' },
          { roll_no: 'BR2CONF01', name: 'Belongs To Branch B', year: 'TE', section: 'A' },
        ],
      },
    });
    expect(impConflict.status).toBe(200);
    expect(impConflict.data.rows_tagged).toBe(4);
    expect(impConflict.data.conflicts).toHaveLength(1);
    expect(impConflict.data.conflicts[0].roll_no).toBe('BR2CONF01');

    const finConflict = await call(
      'POST',
      `/api/admin/branches/${synthBranch1.id}/import/finalize`,
      { body: { import_id: conflictSession } },
    );
    expect(finConflict.status).toBe(422);
    expect(finConflict.data.code).toBe('VALIDATION_ERROR');
    expect(finConflict.data.reason).toBe('IMPORT_SESSION_INCOMPLETE');
    expect(finConflict.data.expected_rows).toBe(5);
    expect(finConflict.data.rows_tagged).toBe(4);

    const { count: afterConflictCountA } = await db
      .from('roll_master')
      .select('*', { head: true, count: 'exact' })
      .eq('event_id', synthEvent.id)
      .eq('branch_id', synthBranch1.id);
    // 1206 + 4 newly merged valid rows = 1210 (ZERO old rows deleted!)
    expect(afterConflictCountA).toBe(1210);

    // (b) Clean 1,200-row valid file in 3 batches (500 + 500 + 200) -> finalize SUCCEEDS!
    const validSession = `imp_ok3_${Date.now()}`;
    const clean1200 = Array.from({ length: 1200 }, (_, i) => ({
      roll_no: `RPOK${String(i + 1).padStart(4, '0')}`,
      name: `Clean Replace Student ${i + 1}`,
      year: 'BE',
      section: 'A',
    }));

    for (const [offset, size] of [
      [0, 500],
      [500, 500],
      [1000, 200],
    ]) {
      const bRes = await call('POST', `/api/admin/branches/${synthBranch1.id}/import`, {
        body: {
          mode: 'replace',
          import_id: validSession,
          expected_rows: 1200,
          force_move: false,
          rows: clean1200.slice(offset, offset + size),
        },
      });
      expect(bRes.status).toBe(200);
    }

    const finValid = await call('POST', `/api/admin/branches/${synthBranch1.id}/import/finalize`, {
      body: { import_id: validSession },
    });
    expect(finValid.status).toBe(200);
    expect(finValid.data.already_finalized).toBe(false);
    expect(finValid.data.removed).toBe(1210);
    expect(finValid.data.kept_registered).toBe(0); // the 2 synthetic registrations were removed before backup restore step

    const { count: finalCountA } = await db
      .from('roll_master')
      .select('*', { head: true, count: 'exact' })
      .eq('event_id', synthEvent.id)
      .eq('branch_id', synthBranch1.id);
    expect(finalCountA).toBe(1200);
  }, 45_000);
});
