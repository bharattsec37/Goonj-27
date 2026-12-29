/**
 * backend/test/http/api-contract.fake.test.js
 *
 * Exercises Express routes, zod validation, middleware, role separation,
 * password isolation, session invalidation, exports, and scanner workflows
 * against `createFakeRepositoriesForContractTestsOnly`.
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

describe('Express HTTP API Contract & Auth Role Isolation (fake repositories)', () => {
  let server;
  let baseUrl;
  let repos;

  beforeEach(async () => {
    repos = createFakeRepositoriesForContractTestsOnly({
      commonAdminPassword: COMMON_PW,
      superAdminPassword: SUPER_PW,
      passLimit: 1,
      registrationOpen: true,
    });
    const app = createApp({ env: TEST_ENV, repositories: repos });
    await new Promise((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const { port } = server.address();
        baseUrl = `http://127.0.0.1:${port}`;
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

  it('handles student registration, duplicate, invalid roll, closed registration, pass limit, waiting approval, and recovery lockout', async () => {
    // 1. Config
    const cfg = await call('GET', '/api/public/config');
    expect(cfg.status).toBe(200);
    expect(cfg.data.ok).toBe(true);
    const eventId = cfg.data.event.id;

    // 2. Invalid roll
    const badRoll = await call('POST', '/api/register', {
      body: { event_id: eventId, name: 'Ghost', branch: 'Computer Science', roll_no: '999999' },
    });
    expect(badRoll.status).toBe(404);
    expect(badRoll.data.code).toBe('ROLL_NOT_FOUND');
    expect(badRoll.data.requestId).toBeTruthy();

    // 3. First valid registration -> confirmed (passLimit = 1)
    const reg1 = await call('POST', '/api/register', {
      body: {
        event_id: eventId,
        name: 'Test Student One',
        branch: 'Computer Science',
        roll_no: ' 123 456 ',
      },
    });
    expect(reg1.status).toBe(200);
    expect(reg1.data.status).toBe('confirmed');
    expect(reg1.data.pass_token).toMatch(/^[0-9a-f]{32}$/);

    // 4. Duplicate registration -> 409 ALREADY_REGISTERED
    const dup = await call('POST', '/api/register', {
      body: {
        event_id: eventId,
        name: 'Test Student One',
        branch: 'Computer Science',
        roll_no: '123456',
      },
    });
    expect(dup.status).toBe(409);
    expect(dup.data.code).toBe('ALREADY_REGISTERED');

    // 5. Second valid registration -> waiting (limit = 1 reached)
    const reg2 = await call('POST', '/api/register', {
      body: {
        event_id: eventId,
        name: 'Test Student Two',
        branch: 'Information Technology',
        roll_no: '234567',
      },
    });
    expect(reg2.status).toBe(200);
    expect(reg2.data.status).toBe('waiting');

    // 6. Regular admin logs in and approves waiting student -> pollStatus becomes confirmed
    const adminLogin = await call('POST', '/api/admin/login', {
      body: { id: 'ADMIN01', password: COMMON_PW },
    });
    expect(adminLogin.status).toBe(200);
    const adminCookie = adminLogin.cookiePair;

    const waitingList = await call('GET', '/api/admin/qr', { cookie: adminCookie });
    expect(waitingList.data.rows).toHaveLength(1);

    const approve = await call('POST', '/api/admin/qr', {
      cookie: adminCookie,
      body: { reg_id: waitingList.data.rows[0].id },
    });
    expect(approve.status).toBe(200);

    const statusPoll = await call('POST', '/api/status', {
      body: { token: reg2.data.pass_token },
    });
    expect(statusPoll.status).toBe(200);
    expect(statusPoll.data.status).toBe('confirmed');

    // 7. Recovery success + NO_MASTER_NAME + 5-fail lockout
    const recOk = await call('POST', '/api/recover', {
      body: { event_id: eventId, roll_no: '123456', name: '  TEST   student one ' },
    });
    expect(recOk.status).toBe(200);
    expect(recOk.data.pass_token).toBe(reg1.data.pass_token);

    await call('POST', '/api/register', {
      body: {
        event_id: eventId,
        name: 'No Name',
        branch: 'Computer Science',
        roll_no: 'NONAME01',
      },
    });
    const noName = await call('POST', '/api/recover', {
      body: { event_id: eventId, roll_no: 'NONAME01', name: 'No Name' },
    });
    expect(noName.status).toBe(403);
    expect(noName.data.code).toBe('NO_MASTER_NAME');

    for (let i = 1; i <= 5; i += 1) {
      const wrong = await call('POST', '/api/recover', {
        body: { event_id: eventId, roll_no: '234567', name: `Wrong ${i}` },
      });
      expect(wrong.data.code).toBe('NAME_MISMATCH');
    }
    const locked = await call('POST', '/api/recover', {
      body: { event_id: eventId, roll_no: '234567', name: 'Test Student Two' },
    });
    expect(locked.status).toBe(429);
    expect(locked.data.code).toBe('RECOVER_LOCKED');

    // 8. Close registration -> new registrations get 403 REGISTRATION_CLOSED
    await call('PATCH', '/api/admin/event', {
      cookie: adminCookie,
      body: { event_id: eventId, registration_open: false },
    });
    const closed = await call('POST', '/api/register', {
      body: {
        event_id: eventId,
        name: 'Test Student Three',
        branch: 'Mechanical',
        roll_no: '345678',
      },
    });
    expect(closed.status).toBe(403);
    expect(closed.data.code).toBe('REGISTRATION_CLOSED');
  });

  it('enforces strict Regular vs Super Admin password separation, permissions, password rotation isolation, and immediate deactivation', async () => {
    // 1. Cross-role password rejection
    const regWithSuperPw = await call('POST', '/api/admin/login', {
      body: { id: 'ADMIN01', password: SUPER_PW },
    });
    expect(regWithSuperPw.status).toBe(401);

    const superWithRegPw = await call('POST', '/api/admin/login', {
      body: { id: 'SUPER01', password: COMMON_PW },
    });
    expect(superWithRegPw.status).toBe(401);

    // 2. Valid logins for both roles
    const regLogin = await call('POST', '/api/admin/login', {
      body: { id: 'ADMIN01', password: COMMON_PW },
    });
    expect(regLogin.status).toBe(200);
    expect(regLogin.data.is_super).toBe(false);
    const regCookie = regLogin.cookiePair;

    const superLogin = await call('POST', '/api/admin/login', {
      body: { id: 'SUPER01', password: SUPER_PW },
    });
    expect(superLogin.status).toBe(200);
    expect(superLogin.data.is_super).toBe(true);
    let superCookie = superLogin.cookiePair;

    // 3. Regular Admin gets 403 on every Super Admin endpoint
    const forbiddenCalls = [
      call('POST', '/api/admin/admins', {
        cookie: regCookie,
        body: { id: 'HACK01', name: 'Hacker' },
      }),
      call('POST', '/api/admin/admins', {
        cookie: regCookie,
        body: { new_password: 'NewCommonPassword#2026' },
      }),
      call('POST', '/api/admin/admins', {
        cookie: regCookie,
        body: { new_super_password: 'NewSuperPassword#2026' },
      }),
      call('PATCH', '/api/admin/qr', {
        cookie: regCookie,
        body: { event_id: 1, pass_limit: 999 },
      }),
      call('PATCH', '/api/admin/event', {
        cookie: regCookie,
        body: { event_id: 1, name: 'Unauthorized Edit' },
      }),
      call('POST', '/api/admin/event', {
        cookie: regCookie,
        body: {
          name: 'Unauthorized Event',
          event_date: '2027-01-01',
          venue: 'Hall',
          pass_limit: 100,
        },
      }),
      call('POST', '/api/admin/branches', {
        cookie: regCookie,
        body: { name: 'Chemical' },
      }),
      call('DELETE', '/api/admin/roll-master', {
        cookie: regCookie,
        body: { all: true, event_id: 1, confirm: 'DELETE ALL' },
      }),
    ];
    for (const res of await Promise.all(forbiddenCalls)) {
      expect(res.status).toBe(403);
      expect(res.data.code).toBe('FORBIDDEN');
    }

    // 4. Super Admin accesses authorized routes (edit event, branches, add regular admin)
    const editEv = await call('PATCH', '/api/admin/event', {
      cookie: superCookie,
      body: { event_id: 1, name: 'Goonj 2027 — Global Odyssey', venue: 'Open Air Theatre' },
    });
    expect(editEv.status).toBe(200);
    expect(editEv.data.event.name).toBe('Goonj 2027 — Global Odyssey');

    const addBranch = await call('POST', '/api/admin/branches', {
      cookie: superCookie,
      body: { name: 'Artificial Intelligence' },
    });
    expect(addBranch.status).toBe(201);

    const addReg = await call('POST', '/api/admin/admins', {
      cookie: superCookie,
      body: { id: 'ADMIN02', name: 'Gate Member Two' },
    });
    expect(addReg.status).toBe(201);

    // 5. Changing common Regular-Admin password invalidates regular sessions and leaves Super Admin password untouched
    const NEXT_COMMON_PW = 'RotatedCommon#2026Pass';
    const rotCommon = await call('POST', '/api/admin/admins', {
      cookie: superCookie,
      body: { new_password: NEXT_COMMON_PW },
    });
    expect(rotCommon.status).toBe(200);

    // Old regular cookie immediately invalidated (pwd_version mismatch -> 401)
    const staleRegMe = await call('GET', '/api/admin/me', { cookie: regCookie });
    expect(staleRegMe.status).toBe(401);

    // Super Admin password is still SUPER_PW (unchanged)
    const superReLogin = await call('POST', '/api/admin/login', {
      body: { id: 'SUPER01', password: SUPER_PW },
    });
    expect(superReLogin.status).toBe(200);

    // Regular Admin logs in with new common password
    const regNewLogin = await call('POST', '/api/admin/login', {
      body: { id: 'ADMIN02', password: NEXT_COMMON_PW },
    });
    expect(regNewLogin.status).toBe(200);
    const admin2Cookie = regNewLogin.cookiePair;

    // 6. Changing Super Admin password leaves Regular-Admin common password untouched
    const NEXT_SUPER_PW = 'RotatedSuper#2026Vault';
    const rotSuper = await call('POST', '/api/admin/admins', {
      cookie: superCookie,
      body: { new_super_password: NEXT_SUPER_PW },
    });
    expect(rotSuper.status).toBe(200);
    superCookie = rotSuper.cookiePair;

    const regStillWorks = await call('POST', '/api/admin/login', {
      body: { id: 'ADMIN01', password: NEXT_COMMON_PW },
    });
    expect(regStillWorks.status).toBe(200);

    // 7. Deactivated Admin immediately loses session access AND cannot log in
    const deac = await call('PATCH', '/api/admin/admins', {
      cookie: superCookie,
      body: { id: 'ADMIN02', active: false },
    });
    expect(deac.status).toBe(200);

    const deacMe = await call('GET', '/api/admin/me', { cookie: admin2Cookie });
    expect(deacMe.status).toBe(401);

    const deacLogin = await call('POST', '/api/admin/login', {
      body: { id: 'ADMIN02', password: NEXT_COMMON_PW },
    });
    expect(deacLogin.status).toBe(401);
  }, 20_000);

  it('completes gate QR scan -> mark attended -> repeat scan ALREADY ENTERED with admin name + CSV/DOCX export', async () => {
    const reg = await call('POST', '/api/register', {
      body: {
        event_id: 1,
        name: 'Test Student One',
        branch: 'Computer Science',
        roll_no: '123456',
      },
    });
    const token = reg.data.pass_token;

    const login = await call('POST', '/api/admin/login', {
      body: { id: 'ADMIN01', password: COMMON_PW },
    });
    const cookie = login.cookiePair;

    const lookup = await call('POST', '/api/admin/scan', {
      cookie,
      body: { action: 'lookup', raw: `GOONJ:${token}` },
    });
    expect(lookup.status).toBe(200);
    expect(lookup.data.token).toBe(token);
    expect(lookup.data.attended_at).toBeNull();

    const attend = await call('POST', '/api/admin/scan', {
      cookie,
      body: { action: 'attend', token },
    });
    expect(attend.status).toBe(200);

    // Bug 4 invariant: EXACTLY ONE MARK_ATTENDED audit row is written per attendance mark
    const logsAfterAttend = await call('GET', '/api/admin/logs', { cookie });
    const markAttendedLogs = logsAfterAttend.data.rows.filter(
      (r) => r.action === 'MARK_ATTENDED' && r.detail?.roll_no === '123456',
    );
    expect(markAttendedLogs).toHaveLength(1);

    const repeatAttend = await call('POST', '/api/admin/scan', {
      cookie,
      body: { action: 'attend', token },
    });
    expect(repeatAttend.status).toBe(409);
    expect(repeatAttend.data.code).toBe('ALREADY_ENTERED');
    expect(repeatAttend.data.requestId).toBeTruthy();
    expect(repeatAttend.data.attended_by_name).toBe('Gate Member One');

    // Repeat scan does NOT add a second MARK_ATTENDED audit row
    const logsAfterRepeat = await call('GET', '/api/admin/logs', { cookie });
    expect(
      logsAfterRepeat.data.rows.filter(
        (r) => r.action === 'MARK_ATTENDED' && r.detail?.roll_no === '123456',
      ),
    ).toHaveLength(1);

    const csvRes = await call('GET', '/api/admin/export?type=attended&format=csv', { cookie });
    expect(csvRes.status).toBe(200);
    expect(csvRes.data).toContain('Gate Member One');

    const docxRes = await fetch(`${baseUrl}/api/admin/export?type=attended&format=docx`, {
      headers: { Cookie: cookie },
    });
    expect(docxRes.status).toBe(200);
    expect((await docxRes.arrayBuffer()).byteLength).toBeGreaterThan(1000);
  });
});
