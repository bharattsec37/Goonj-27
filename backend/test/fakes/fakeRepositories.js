/**
 * backend/test/fakes/fakeRepositories.js
 *
 * TEST-ONLY IN-MEMORY REPOSITORY DOUBLE.
 * Used exclusively by Express HTTP contract tests (`test/http/*.fake.test.js`)
 * and Playwright browser/SW smoke tests.
 *
 * IMPORTANT: Never imported by `backend/src/` or `frontend/src/`, and NEVER
 * counted as evidence for Postgres SQL, RLS, or database concurrency.
 */
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';

const normalizeRoll = (s) => String(s ?? '').trim().replace(/\s+/g, '').toUpperCase();
const normalizeName = (s) => String(s ?? '').trim().replace(/\s+/g, ' ').toLowerCase();

export function createFakeRepositoriesForContractTestsOnly({
  commonAdminPassword = 'CommonGate#2026Password',
  superAdminPassword = 'SuperAdmin#2026Password',
  passLimit = 500,
  registrationOpen = true,
} = {}) {
  let eventSeq = 1;
  let branchSeq = 3;
  let gallerySeq = 0;
  let auditSeq = 0;

  const events = [
    {
      id: 1,
      name: 'Goonj Cultural Fest',
      event_date: '2026-02-15',
      venue: 'Main Auditorium',
      pass_limit: passLimit,
      registration_open: registrationOpen,
      is_active: true,
      created_at: new Date().toISOString(),
    },
  ];

  const branches = [
    { id: 1, name: 'Computer Science', sort: 1, active: true },
    { id: 2, name: 'Information Technology', sort: 2, active: true },
    { id: 3, name: 'Mechanical', sort: 3, active: true },
  ];

  const rollMaster = [
    { event_id: 1, roll_no: '123456', name: 'Test Student One', branch_id: 1 },
    { event_id: 1, roll_no: '234567', name: 'Test Student Two', branch_id: 2 },
    { event_id: 1, roll_no: '345678', name: 'Test Student Three', branch_id: 3 },
    { event_id: 1, roll_no: 'NONAME01', name: null, branch_id: 1 },
  ];

  const registrations = [];
  const recoverAttempts = new Map();
  const loginAttempts = new Map();

  const admins = [
    {
      id: 'SUPER01',
      name: 'Super Admin',
      is_super: true,
      active: true,
      created_at: new Date().toISOString(),
      last_login: null,
      last_seen: null,
    },
    {
      id: 'ADMIN01',
      name: 'Gate Member One',
      is_super: false,
      active: true,
      created_at: new Date().toISOString(),
      last_login: null,
      last_seen: null,
    },
  ];

  const settings = new Map([
    ['admin_password_hash', bcrypt.hashSync(commonAdminPassword, 10)],
    ['super_password_hash', bcrypt.hashSync(superAdminPassword, 10)],
    ['admin_pwd_version', '1'],
    ['super_pwd_version', '1'],
  ]);

  const galleryItems = [];
  const auditLogs = [];

  const appendAudit = async (admin, action, detail = {}) => {
    auditSeq += 1;
    auditLogs.unshift({
      id: auditSeq,
      at: new Date().toISOString(),
      admin_id: admin.id,
      admin_name: admin.name,
      action,
      detail,
    });
  };

  return {
    async ping() {},

    async getSetupSignals(eventId) {
      const activeBranches = branches
        .filter((b) => b.active)
        .sort((a, b) => a.sort - b.sort)
        .map((b) => ({
          id: b.id,
          name: b.name,
          roll_count: rollMaster.filter(
            (r) => r.event_id === Number(eventId) && r.branch_id === b.id,
          ).length,
        }));
      const totalRolls = rollMaster.filter((r) => r.event_id === Number(eventId)).length;
      const assigned = activeBranches.reduce((sum, b) => sum + b.roll_count, 0);
      return {
        activeBranches,
        totalRolls,
        unassignedRolls: Math.max(0, totalRolls - assigned),
        homepagePublished: false,
        activeFrames: 0,
      };
    },

    events: {
      async getActive() {
        return events.find((e) => e.is_active) ?? null;
      },
      async getById(id) {
        return events.find((e) => e.id === Number(id)) ?? null;
      },
      async update(id, patch) {
        const ev = events.find((e) => e.id === Number(id));
        if (ev) Object.assign(ev, patch);
      },
      async startNew({ name, eventDate, venue, passLimit: limit, admin }) {
        for (const ev of events) {
          ev.is_active = false;
          ev.registration_open = false;
        }
        eventSeq += 1;
        events.push({
          id: eventSeq,
          name,
          event_date: eventDate,
          venue,
          pass_limit: limit,
          registration_open: false,
          is_active: true,
          created_at: new Date().toISOString(),
        });
        await appendAudit(admin, 'START_NEW_EVENT', { id: eventSeq, name });
        return { ok: true, event_id: eventSeq };
      },
      async setPassLimit({ eventId, limit, admin }) {
        const ev = events.find((e) => e.id === Number(eventId));
        if (!ev) return { ok: false, code: 'NOT_FOUND', message: 'Event not found.' };
        if (limit < ev.pass_limit) {
          return {
            ok: false,
            code: 'LIMIT_DECREASE',
            message: 'Limit can only be increased, not decreased.',
          };
        }
        ev.pass_limit = limit;
        await appendAudit(admin, 'SET_PASS_LIMIT', { new: limit, event_id: ev.id });
        return { ok: true, limit };
      },
    },

    branches: {
      async listActive() {
        return branches
          .filter((b) => b.active)
          .sort((a, b) => a.sort - b.sort)
          .map(({ id, name }) => ({ id, name }));
      },
      async listAll() {
        return [...branches].sort((a, b) => a.sort - b.sort);
      },
      async create(name) {
        if (branches.some((b) => b.name === name)) {
          const err = new Error('Duplicate branch');
          err.code = '23505';
          throw err;
        }
        branchSeq += 1;
        const sort = branches.length + 1;
        branches.push({ id: branchSeq, name, sort, active: true });
        return { id: branchSeq };
      },
      async update(id, patch) {
        if (patch.name && branches.some((b) => b.name === patch.name && b.id !== Number(id))) {
          const err = new Error('Duplicate branch');
          err.code = '23505';
          throw err;
        }
        const b = branches.find((item) => item.id === Number(id));
        if (b) Object.assign(b, patch);
      },
    },

    registrations: {
      async register({ eventId, name, branch, rollNo }) {
        const roll = normalizeRoll(rollNo);
        const ev = events.find((e) => e.id === Number(eventId) && e.is_active);
        if (!ev || !ev.registration_open) {
          return { ok: false, code: 'REGISTRATION_CLOSED', message: 'Registration is closed.' };
        }
        if (!branches.some((b) => b.name === branch && b.active)) {
          return {
            ok: false,
            code: 'INVALID_BRANCH',
            message: 'Please select a valid active branch.',
          };
        }
        if (!rollMaster.some((r) => r.event_id === ev.id && r.roll_no === roll)) {
          return { ok: false, code: 'ROLL_NOT_FOUND', message: 'Roll no. not found.' };
        }
        if (registrations.some((r) => r.event_id === ev.id && r.roll_no === roll)) {
          return {
            ok: false,
            code: 'ALREADY_REGISTERED',
            message: 'This roll number is already registered.',
          };
        }
        const confirmed = registrations.filter(
          (r) => r.event_id === ev.id && r.status === 'confirmed',
        ).length;
        const status = confirmed < ev.pass_limit ? 'confirmed' : 'waiting';
        const token = crypto.randomBytes(16).toString('hex');
        registrations.push({
          id: crypto.randomUUID(),
          event_id: ev.id,
          name: name.trim(),
          branch,
          roll_no: roll,
          pass_token: token,
          status,
          created_at: new Date().toISOString(),
          approved_by: null,
          approved_at: null,
          attended_at: null,
          attended_by: null,
        });
        return { ok: true, status, pass_token: token };
      },

      async recover({ eventId, name, rollNo }) {
        const roll = normalizeRoll(rollNo);
        const key = `${eventId}:${roll}`;
        const fails = recoverAttempts.get(key) ?? 0;
        if (fails >= 5) {
          return {
            ok: false,
            code: 'RECOVER_LOCKED',
            message: 'Too many wrong attempts. Please wait 15 minutes and try again.',
          };
        }
        const master = rollMaster.find((r) => r.event_id === Number(eventId) && r.roll_no === roll);
        if (!master) {
          recoverAttempts.set(key, fails + 1);
          return { ok: false, code: 'ROLL_NOT_FOUND', message: 'Roll no. not found.' };
        }
        if (!master.name) {
          return {
            ok: false,
            code: 'NO_MASTER_NAME',
            message: 'Contact the committee desk to reset your pass.',
          };
        }
        if (normalizeName(master.name) !== normalizeName(name)) {
          recoverAttempts.set(key, fails + 1);
          return { ok: false, code: 'NAME_MISMATCH', message: 'Name does not match our records.' };
        }
        recoverAttempts.set(key, 0);
        const reg = registrations.find(
          (r) => r.event_id === Number(eventId) && r.roll_no === roll,
        );
        if (!reg) {
          return { ok: false, code: 'NOT_REGISTERED', message: 'No registration found.' };
        }
        return {
          ok: true,
          pass_token: reg.pass_token,
          name: reg.name,
          branch: reg.branch,
          roll_no: reg.roll_no,
          status: reg.status,
        };
      },

      async lookupPass(token) {
        const reg = registrations.find((r) => r.pass_token === token);
        if (!reg) return { ok: false, code: 'NOT_FOUND', message: 'Pass not found.' };
        return {
          ok: true,
          status: reg.status,
          name: reg.name,
          roll_no: reg.roll_no,
          branch: reg.branch,
        };
      },

      async approve({ regId, admin }) {
        const reg = registrations.find((r) => r.id === regId);
        if (!reg) return { ok: false, code: 'NOT_FOUND', message: 'Registration not found.' };
        if (reg.status === 'confirmed') {
          return { ok: false, code: 'ALREADY_CONFIRMED', message: 'Already confirmed.' };
        }
        reg.status = 'confirmed';
        reg.approved_by = admin.id;
        reg.approved_at = new Date().toISOString();
        await appendAudit(admin, 'APPROVE_WAITING', { reg_id: regId, roll_no: reg.roll_no });
        return { ok: true };
      },

      async markAttended({ token, admin }) {
        const reg = registrations.find((r) => r.pass_token === token);
        if (!reg) return { ok: false, code: 'INVALID_QR', message: 'QR code not recognised.' };
        if (reg.status === 'waiting') {
          return {
            ok: false,
            code: 'NOT_CONFIRMED',
            message: 'Pass is on the waiting list.',
            name: reg.name,
            roll_no: reg.roll_no,
            branch: reg.branch,
          };
        }
        if (reg.attended_at) {
          return {
            ok: false,
            code: 'ALREADY_ENTERED',
            message: 'Already entered.',
            attended_at: reg.attended_at,
            attended_by: reg.attended_by,
            name: reg.name,
            roll_no: reg.roll_no,
            branch: reg.branch,
          };
        }
        reg.attended_at = new Date().toISOString();
        reg.attended_by = admin.id;
        await appendAudit(admin, 'MARK_ATTENDED', { roll_no: reg.roll_no });
        return { ok: true, name: reg.name, roll_no: reg.roll_no, branch: reg.branch };
      },

      async resetPass({ eventId, rollNo, admin }) {
        const roll = normalizeRoll(rollNo);
        const idx = registrations.findIndex(
          (r) => r.event_id === Number(eventId) && r.roll_no === roll,
        );
        if (idx < 0) return { ok: false, code: 'NOT_FOUND', message: 'No registration found.' };
        registrations.splice(idx, 1);
        recoverAttempts.delete(`${eventId}:${roll}`);
        await appendAudit(admin, 'RESET_PASS', { roll_no: roll });
        return { ok: true };
      },

      async findByToken(token) {
        return registrations.find((r) => r.pass_token === token) ?? null;
      },
      async findByRoll(eventId, rollNo) {
        const roll = normalizeRoll(rollNo);
        return (
          registrations.find((r) => r.event_id === Number(eventId) && r.roll_no === roll) ?? null
        );
      },
      async page({ eventId, type, q, from, to }) {
        let rows = registrations.filter((r) => r.event_id === Number(eventId));
        if (type === 'attended') rows = rows.filter((r) => Boolean(r.attended_at));
        if (q) {
          const needle = q.toLowerCase();
          rows = rows.filter(
            (r) =>
              r.name.toLowerCase().includes(needle) || r.roll_no.toLowerCase().includes(needle),
          );
        }
        return { rows: rows.slice(from, to + 1), total: rows.length };
      },
      async waitingPage({ eventId, from, to }) {
        const rows = registrations.filter(
          (r) => r.event_id === Number(eventId) && r.status === 'waiting',
        );
        return { rows: rows.slice(from, to + 1), total: rows.length };
      },
      async counts(eventId) {
        const rows = registrations.filter((r) => r.event_id === Number(eventId));
        return {
          registered: rows.length,
          confirmed: rows.filter((r) => r.status === 'confirmed').length,
          waiting: rows.filter((r) => r.status === 'waiting').length,
          attended: rows.filter((r) => Boolean(r.attended_at)).length,
        };
      },
      async exportRows({ eventId, type }) {
        const rows = registrations.filter((r) => r.event_id === Number(eventId));
        return type === 'attended' ? rows.filter((r) => Boolean(r.attended_at)) : rows;
      },
      async backupRows(eventId) {
        return registrations.filter((r) => r.event_id === Number(eventId));
      },
    },

    rollMaster: {
      async page({ eventId, q, from, to }) {
        let rows = rollMaster.filter((r) => r.event_id === Number(eventId));
        if (q) rows = rows.filter((r) => r.roll_no.includes(q.toUpperCase()));
        return { rows: rows.slice(from, to + 1), total: rows.length };
      },
      async existingRolls(eventId) {
        return new Set(
          rollMaster.filter((r) => r.event_id === Number(eventId)).map((r) => r.roll_no),
        );
      },
      async insertMany(rows) {
        rollMaster.push(...rows);
      },
      async insertOne(row) {
        if (rollMaster.some((r) => r.event_id === row.event_id && r.roll_no === row.roll_no)) {
          return false;
        }
        rollMaster.push(row);
        return true;
      },
      async deleteOne(eventId, rollNo) {
        const idx = rollMaster.findIndex(
          (r) => r.event_id === Number(eventId) && r.roll_no === rollNo,
        );
        if (idx >= 0) rollMaster.splice(idx, 1);
      },
      async deleteAll(eventId) {
        const before = rollMaster.length;
        for (let i = rollMaster.length - 1; i >= 0; i -= 1) {
          if (rollMaster[i].event_id === Number(eventId)) rollMaster.splice(i, 1);
        }
        return before - rollMaster.length;
      },
      async exportRows(eventId) {
        return rollMaster.filter((r) => r.event_id === Number(eventId));
      },
    },

    admins: {
      async findById(id) {
        return admins.find((a) => a.id === id) ?? null;
      },
      async list() {
        return [...admins];
      },
      async create({ id, name }) {
        admins.push({
          id,
          name,
          is_super: false,
          active: true,
          created_at: new Date().toISOString(),
          last_login: null,
          last_seen: null,
        });
      },
      async setActive(id, active) {
        const found = admins.find((a) => a.id === id);
        if (found) found.active = active;
      },
      async markSeen(id) {
        const found = admins.find((a) => a.id === id);
        if (found) found.last_seen = new Date().toISOString();
      },
      async recordLogin({ id }) {
        const found = admins.find((a) => a.id === id);
        if (found) {
          const now = new Date().toISOString();
          found.last_login = now;
          found.last_seen = now;
        }
      },
    },

    settings: {
      async get(key) {
        return settings.get(key) ?? null;
      },
      async set(key, value) {
        settings.set(key, String(value));
      },
    },

    audit: {
      append: appendAudit,
      async page({ q, from, to }) {
        let rows = [...auditLogs];
        if (q) {
          const needle = q.toLowerCase();
          rows = rows.filter(
            (r) =>
              r.action.toLowerCase().includes(needle) ||
              r.admin_name.toLowerCase().includes(needle),
          );
        }
        return { rows: rows.slice(from, to + 1), total: rows.length };
      },
    },

    loginAttempts: {
      async isLocked(ip, adminId) {
        return (loginAttempts.get(`${ip}:${adminId}`) ?? 0) >= 5;
      },
      async recordFailure(ip, adminId) {
        const key = `${ip}:${adminId}`;
        const next = (loginAttempts.get(key) ?? 0) + 1;
        loginAttempts.set(key, next);
        return next;
      },
      async clear(ip, adminId) {
        loginAttempts.delete(`${ip}:${adminId}`);
      },
    },

    gallery: {
      publicUrl: (p) => `https://example.supabase.co/storage/v1/object/public/gallery/${p}`,
      pathFromPublicUrl: (u) => u?.split('/gallery/')[1] ?? null,
      async listPublic() {
        return [...galleryItems];
      },
      async listAll() {
        return [...galleryItems];
      },
      async getById(id) {
        return galleryItems.find((g) => g.id === Number(id)) ?? null;
      },
      async insert(row) {
        gallerySeq += 1;
        const created = { id: gallerySeq, created_at: new Date().toISOString(), ...row };
        galleryItems.push(created);
        return { id: gallerySeq };
      },
      async remove(id) {
        const idx = galleryItems.findIndex((g) => g.id === Number(id));
        if (idx >= 0) galleryItems.splice(idx, 1);
      },
      async createSignedUpload(p) {
        return { signedUrl: `https://example.supabase.co/upload/${p}` };
      },
      async removeObjects() {},
    },
  };
}
