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
  schemaBehindIds = [],
} = {}) {
  let eventSeq = 1;
  let branchSeq = 3;
  let gallerySeq = 0;
  let frameSeq = 0;
  let auditSeq = 0;
  let behindSet = new Set(schemaBehindIds);

  const events = [
    {
      id: 1,
      name: 'Goonj Cultural Fest',
      event_date: '2026-02-15',
      venue: 'Main Auditorium',
      pass_limit: passLimit,
      registration_open: registrationOpen,
      upload_drive_url: null,
      main_drive_url: null,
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
  const photoFrames = [];
  const frameBlobs = new Map();
  const siteContentByEvent = new Map();
  const siteRevisionsByEvent = new Map();
  const importSessions = new Map();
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

    __setSchemaBehindIds(ids = []) {
      behindSet = new Set(ids);
    },

    async getSchemaStatus() {
      const files = [
        ['001', '001_init.sql'],
        ['002', '002_security_and_storage.sql'],
        ['003', '003_hardening_and_features.sql'],
        ['004', '004_table_grants.sql'],
        ['005', '005_branch_student_data.sql'],
        ['006', '006_photo_frames.sql'],
        ['007', '007_event_photo_drive.sql'],
        ['008', '008_site_content.sql'],
        ['009', '009_schema_status_and_import_sessions.sql'],
      ];
      const migrations = files.map(([id, file]) => {
        const ok = !behindSet.has(id);
        return { id, file, ok, missing: ok ? [] : [`migration:${file}`] };
      });
      const missing = migrations.filter((m) => !m.ok).map((m) => m.id);
      return {
        ok: true,
        schema_ok: missing.length === 0,
        missing,
        migrations,
      };
    },

    async getProdReadinessAudit() {
      const schema = await this.getSchemaStatus();
      const tableNames = [
        'admin_logins',
        'admins',
        'audit_log',
        'branches',
        'events',
        'gallery_items',
        'import_sessions',
        'login_attempts',
        'photo_frames',
        'recover_attempts',
        'registrations',
        'roll_master',
        'settings',
        'site_content',
        'site_content_revisions',
      ];
      const fnNames = [
        'approve_waiting(uuid,text,text)',
        'clear_branch_rolls(bigint,bigint,text,text)',
        'finalize_branch_import(bigint,bigint,text,text,text)',
        'get_admin_dashboard()',
        'get_branch_stats(bigint)',
        'import_branch_rolls(bigint,bigint,text,jsonb,boolean,text,text)',
        'login_clear(text,text)',
        'login_is_locked(text,text)',
        'login_record_failure(text,text)',
        'lookup_pass(text)',
        'mark_attended(text,text,text)',
        'normalize_roll(text)',
        'preview_branch_conflicts(bigint,bigint,text[])',
        'prod_readiness_audit()',
        'publish_site_content(bigint,jsonb,text,text,text)',
        'recover_pass(text,text,bigint)',
        'register_student(bigint,text,text,text)',
        'reset_pass(text,bigint,text,text)',
        'schema_status()',
        'set_pass_limit(bigint,integer,text,text)',
        'start_new_event(text,date,text,integer,text,text)',
      ];
      return {
        ok: true,
        schema,
        rls_tables: tableNames.map((t) => ({ table_name: t, rls_enabled: true, policy_count: 0 })),
        storage_write_policies: [],
        function_grants: fnNames.map((signature) => ({
          signature,
          security_definer: true,
          has_search_path: true,
          anon_can_execute: false,
          authenticated_can_execute: false,
          service_role_can_execute: true,
        })),
        table_grants: tableNames.map((t) => ({
          table_name: t,
          service_role_has_crud: true,
          anon_has_any: false,
          authenticated_has_any: false,
        })),
        buckets: [
          { id: 'frames', public: true, file_size_limit: 524288, allowed_mime_types: ['image/webp', 'image/png'] },
          { id: 'gallery', public: true, file_size_limit: 262144, allowed_mime_types: ['image/webp', 'image/jpeg', 'image/png'] },
        ],
      };
    },

    async getAdminDashboard() {
      const ev = events.find((e) => e.is_active) ?? null;
      if (!ev) return { ok: false, code: 'NO_ACTIVE_EVENT', message: 'No active event found.' };
      const regRows = registrations.filter((r) => r.event_id === ev.id);
      const activeBranches = branches
        .filter((b) => b.active)
        .sort((a, b) => a.sort - b.sort)
        .map((b) => ({
          id: b.id,
          name: b.name,
          roll_count: rollMaster.filter((r) => r.event_id === ev.id && r.branch_id === b.id).length,
        }));
      const totalRolls = rollMaster.filter((r) => r.event_id === ev.id).length;
      const assigned = activeBranches.reduce((sum, b) => sum + b.roll_count, 0);
      return {
        ok: true,
        event: {
          id: ev.id,
          name: ev.name,
          event_date: ev.event_date,
          venue: ev.venue,
          pass_limit: ev.pass_limit,
          registration_open: ev.registration_open,
          upload_drive_url: ev.upload_drive_url ?? null,
          main_drive_url: ev.main_drive_url ?? null,
        },
        counters: {
          registered: regRows.length,
          confirmed: regRows.filter((r) => r.status === 'confirmed').length,
          waiting: regRows.filter((r) => r.status === 'waiting').length,
          attended: regRows.filter((r) => Boolean(r.attended_at)).length,
          limit: ev.pass_limit,
        },
        signals: {
          activeBranches,
          totalRolls,
          unassignedRolls: Math.max(0, totalRolls - assigned),
          homepagePublished: siteContentByEvent.has(ev.id),
          activeFrames: photoFrames.filter((f) => f.active).length,
        },
        schema: await this.getSchemaStatus(),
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
        const chosenBranch = branches.find((b) => b.name === branch && b.active);
        if (!chosenBranch) {
          return {
            ok: false,
            code: 'INVALID_BRANCH',
            message: 'Please select a valid active branch.',
          };
        }
        const master = rollMaster.find((r) => r.event_id === ev.id && r.roll_no === roll);
        if (!master) {
          return { ok: false, code: 'ROLL_NOT_FOUND', message: 'Roll no. not found.' };
        }
        if (master.branch_id != null && master.branch_id !== chosenBranch.id) {
          return {
            ok: false,
            code: 'ROLL_BRANCH_MISMATCH',
            message:
              'Roll number does not belong to the selected branch. Check your branch or contact the committee.',
          };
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
          branch: chosenBranch.name,
          branch_id: master.branch_id ?? chosenBranch.id,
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
      async countByBranch(eventId, branchId) {
        return registrations.filter(
          (r) => r.event_id === Number(eventId) && r.branch_id === Number(branchId),
        ).length;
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
      async page({ eventId, branchId, q, from, to }) {
        let rows = rollMaster.filter((r) => r.event_id === Number(eventId));
        if (branchId !== undefined && branchId !== null) {
          rows = rows.filter((r) => r.branch_id === Number(branchId));
        }
        if (q) {
          const needle = q.toLowerCase();
          rows = rows.filter(
            (r) =>
              r.roll_no.toLowerCase().includes(needle) ||
              String(r.name ?? '')
                .toLowerCase()
                .includes(needle),
          );
        }
        return { rows: rows.slice(from, to + 1), total: rows.length };
      },
      async pageByBranch({ eventId, branchId, q, from, to }) {
        let rows = rollMaster.filter(
          (r) => r.event_id === Number(eventId) && r.branch_id === Number(branchId),
        );
        if (q) {
          const needle = q.toLowerCase();
          rows = rows.filter(
            (r) =>
              r.roll_no.toLowerCase().includes(needle) ||
              String(r.name ?? '')
                .toLowerCase()
                .includes(needle) ||
              String(r.section ?? '')
                .toLowerCase()
                .includes(needle) ||
              String(r.year ?? '')
                .toLowerCase()
                .includes(needle),
          );
        }
        return { rows: rows.slice(from, to + 1), total: rows.length };
      },
      async findOne(eventId, rollNo) {
        return (
          rollMaster.find(
            (r) => r.event_id === Number(eventId) && r.roll_no === normalizeRoll(rollNo),
          ) ?? null
        );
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
      async deleteOne(eventId, rollNo, branchId) {
        const idx = rollMaster.findIndex(
          (r) =>
            r.event_id === Number(eventId) &&
            r.roll_no === rollNo &&
            (branchId == null || r.branch_id === Number(branchId)),
        );
        if (idx < 0) return 0;
        rollMaster.splice(idx, 1);
        return 1;
      },
      async deleteOneInBranch(eventId, branchId, rollNo) {
        const idx = rollMaster.findIndex(
          (r) =>
            r.event_id === Number(eventId) &&
            r.branch_id === Number(branchId) &&
            r.roll_no === rollNo,
        );
        if (idx < 0) return 0;
        rollMaster.splice(idx, 1);
        return 1;
      },
      async deleteAll(eventId) {
        const evId = Number(eventId);
        const regRolls = new Set(
          registrations.filter((r) => r.event_id === evId).map((r) => r.roll_no),
        );
        let deleted = 0;
        let keptRegistered = 0;
        for (let i = rollMaster.length - 1; i >= 0; i -= 1) {
          if (rollMaster[i].event_id === evId) {
            if (regRolls.has(rollMaster[i].roll_no)) {
              keptRegistered += 1;
            } else {
              rollMaster.splice(i, 1);
              deleted += 1;
            }
          }
        }
        return { deleted, kept_registered: keptRegistered };
      },
      async previewBranchConflicts({ eventId, branchId, rolls }) {
        const evId = Number(eventId);
        const brId = Number(branchId);
        const rollSet = new Set((rolls ?? []).map((r) => normalizeRoll(r)));
        const conflicting = rollMaster.filter(
          (rm) =>
            rm.event_id === evId &&
            rm.branch_id != null &&
            rm.branch_id !== brId &&
            rollSet.has(rm.roll_no),
        );
        const conflictRegs = conflicting.filter((rm) =>
          registrations.some((r) => r.event_id === evId && r.roll_no === rm.roll_no),
        ).length;
        return {
          ok: true,
          conflict_rolls: conflicting.length,
          conflict_registrations: conflictRegs,
          conflicting_roll_nos: conflicting.map((rm) => rm.roll_no).sort(),
          branch_in_master: rollMaster.filter(
            (rm) => rm.event_id === evId && rm.branch_id === brId,
          ).length,
          branch_registered: registrations.filter(
            (r) => r.event_id === evId && r.branch_id === brId,
          ).length,
        };
      },
      async importBranchRolls({ eventId, branchId, mode, rows, forceMove, admin }) {
        const evId = Number(eventId);
        const brId = Number(branchId);
        const targetBranch = branches.find((b) => b.id === brId);
        if (!targetBranch) return { ok: false, code: 'NOT_FOUND', message: 'Branch not found.' };

        let importId = null;
        let expectedRows = null;
        if (mode.startsWith('replace_batch:')) {
          const rest = mode.slice(14);
          const sep = rest.indexOf(':');
          if (sep <= 0) {
            return {
              ok: false,
              code: 'VALIDATION_ERROR',
              message: 'Replace batch mode must be replace_batch:<import_id>:<expected_rows>.',
            };
          }
          importId = rest.slice(0, sep).trim();
          expectedRows = Number.parseInt(rest.slice(sep + 1).trim(), 10);
          if (!importId || !Number.isInteger(expectedRows) || expectedRows <= 0) {
            return {
              ok: false,
              code: 'VALIDATION_ERROR',
              message: 'Invalid import_id or expected_rows.',
            };
          }
          const existingSession = importSessions.get(importId);
          if (!existingSession) {
            importSessions.set(importId, {
              import_id: importId,
              event_id: evId,
              branch_id: brId,
              expected_rows: expectedRows,
              batches_received: 0,
              rows_tagged: 0,
              status: 'open',
            });
          } else if (existingSession.status !== 'open') {
            return {
              ok: false,
              code: 'VALIDATION_ERROR',
              message: 'Import session is already finalized.',
            };
          } else if (
            existingSession.event_id !== evId ||
            existingSession.branch_id !== brId ||
            existingSession.expected_rows !== expectedRows
          ) {
            return {
              ok: false,
              code: 'VALIDATION_ERROR',
              message: 'Import session parameters do not match existing open session.',
            };
          }
        } else if (mode !== 'merge') {
          return {
            ok: false,
            code: 'VALIDATION_ERROR',
            message: 'Legacy single-call replace mode has been removed.',
          };
        }

        let added = 0;
        let updated = 0;
        let unchanged = 0;
        const removed = 0;
        const keptRegistered = 0;
        const conflicts = [];
        const invalid = [];

        for (const item of rows) {
          const rawRoll = String(item.roll_no ?? '').trim();
          const name = String(item.name ?? '').trim() || null;
          const year = String(item.year ?? '').trim() || null;
          const section = String(item.section ?? '').trim() || null;
          const extra = item.extra && typeof item.extra === 'object' ? item.extra : {};

          // Exact Excel scientific notation only (e.g. 1.23E+11); accepts 21E045
          if (/^[+-]?\d+(\.\d+)?e\+\d+$/i.test(rawRoll)) {
            invalid.push({
              roll_no: rawRoll,
              reason: 'Scientific notation detected (format roll column as Text)',
            });
            continue;
          }
          const roll = normalizeRoll(rawRoll);
          if (!/^[A-Z0-9]{3,12}$/.test(roll)) {
            invalid.push({
              roll_no: rawRoll,
              reason: 'Roll number must be 3–12 letters or digits',
            });
            continue;
          }
          if (!name || name.length > 120) {
            invalid.push({
              roll_no: roll,
              reason: 'Student name is required (max 120 chars)',
            });
            continue;
          }

          const existing = rollMaster.find((r) => r.event_id === evId && r.roll_no === roll);
          if (!existing) {
            rollMaster.push({
              event_id: evId,
              roll_no: roll,
              name,
              branch_id: brId,
              year,
              section,
              extra,
              import_id: importId,
            });
            added += 1;
          } else if (existing.branch_id != null && existing.branch_id !== brId) {
            if (forceMove) {
              Object.assign(existing, {
                branch_id: brId,
                name,
                year,
                section,
                extra,
                ...(importId ? { import_id: importId } : {}),
              });
              for (const reg of registrations) {
                if (reg.event_id === evId && reg.roll_no === roll) {
                  reg.branch_id = brId;
                  reg.branch = targetBranch.name;
                }
              }
              updated += 1;
            } else {
              const other = branches.find((b) => b.id === existing.branch_id);
              conflicts.push({
                roll_no: roll,
                existing_branch_id: existing.branch_id,
                existing_branch_name: other?.name ?? 'Other branch',
              });
            }
          } else if (
            existing.branch_id === brId &&
            existing.name === name &&
            (existing.year ?? null) === year &&
            (existing.section ?? null) === section &&
            JSON.stringify(existing.extra ?? {}) === JSON.stringify(extra)
          ) {
            if (importId) existing.import_id = importId;
            unchanged += 1;
          } else {
            Object.assign(existing, {
              branch_id: brId,
              name,
              year,
              section,
              extra,
              ...(importId ? { import_id: importId } : {}),
            });
            updated += 1;
          }
        }

        let taggedTotal = 0;
        if (importId) {
          taggedTotal = rollMaster.filter(
            (r) => r.event_id === evId && r.branch_id === brId && r.import_id === importId,
          ).length;
          const sess = importSessions.get(importId);
          if (sess) {
            sess.batches_received += 1;
            sess.rows_tagged = taggedTotal;
          }
        }

        await appendAudit(admin, 'IMPORT_BRANCH_ROLLS', {
          event_id: evId,
          branch_id: brId,
          mode,
          import_id: importId,
          expected_rows: expectedRows,
          rows_tagged: taggedTotal,
          added,
          updated,
          unchanged,
          removed,
          kept_registered: keptRegistered,
          conflicts: conflicts.length,
          invalid: invalid.length,
        });

        return {
          ok: true,
          added,
          updated,
          unchanged,
          removed,
          kept_registered: keptRegistered,
          affected_registrations: keptRegistered,
          rows_tagged: taggedTotal,
          conflicts,
          invalid,
        };
      },
      async finalizeBranchImport({ eventId, branchId, importId, admin }) {
        const evId = Number(eventId);
        const brId = Number(branchId);
        const sess = importSessions.get(importId);
        if (!sess || sess.event_id !== evId || sess.branch_id !== brId) {
          return {
            ok: false,
            code: 'VALIDATION_ERROR',
            reason: 'IMPORT_SESSION_NOT_FOUND',
            message: 'Import session not found for this event and branch.',
          };
        }
        if (sess.status === 'finalized') {
          return {
            ok: true,
            already_finalized: true,
            removed: 0,
            kept_registered: 0,
            affected_registrations: 0,
          };
        }
        const actualTagged = rollMaster.filter(
          (rm) => rm.event_id === evId && rm.branch_id === brId && rm.import_id === importId,
        ).length;
        if (sess.expected_rows <= 0 || actualTagged !== sess.expected_rows) {
          return {
            ok: false,
            code: 'VALIDATION_ERROR',
            reason: 'IMPORT_SESSION_INCOMPLETE',
            expected_rows: sess.expected_rows,
            rows_tagged: actualTagged,
            message: `Cannot finalize incomplete import session: ${actualTagged} of ${sess.expected_rows} expected rows tagged.`,
          };
        }
        sess.status = 'finalized';
        sess.rows_tagged = actualTagged;

        const regRolls = new Set(
          registrations.filter((r) => r.event_id === evId).map((r) => r.roll_no),
        );
        let removed = 0;
        let keptRegistered = 0;
        for (let i = rollMaster.length - 1; i >= 0; i -= 1) {
          const rm = rollMaster[i];
          if (rm.event_id === evId && rm.branch_id === brId && rm.import_id !== importId) {
            if (regRolls.has(rm.roll_no)) {
              keptRegistered += 1;
            } else {
              rollMaster.splice(i, 1);
              removed += 1;
            }
          }
        }
        await appendAudit(admin, 'FINALIZE_BRANCH_REPLACE', {
          event_id: evId,
          branch_id: brId,
          import_id: importId,
          removed,
          kept_registered: keptRegistered,
        });
        return {
          ok: true,
          already_finalized: false,
          removed,
          kept_registered: keptRegistered,
          affected_registrations: keptRegistered,
        };
      },
      async clearBranchRolls({ eventId, branchId, admin }) {
        const evId = Number(eventId);
        const brId = Number(branchId);
        const regRolls = new Set(
          registrations.filter((r) => r.event_id === evId).map((r) => r.roll_no),
        );
        let deleted = 0;
        let keptRegistered = 0;
        for (let i = rollMaster.length - 1; i >= 0; i -= 1) {
          const rm = rollMaster[i];
          if (rm.event_id === evId && rm.branch_id === brId) {
            if (regRolls.has(rm.roll_no)) {
              keptRegistered += 1;
            } else {
              rollMaster.splice(i, 1);
              deleted += 1;
            }
          }
        }
        await appendAudit(admin, 'CLEAR_BRANCH_ROLLS', {
          event_id: evId,
          branch_id: brId,
          deleted,
          kept_registered: keptRegistered,
          preserved_registrations: keptRegistered,
        });
        return {
          ok: true,
          deleted,
          kept_registered: keptRegistered,
          preserved_registrations: keptRegistered,
        };
      },
      async getBranchStats(eventId) {
        const evId = Number(eventId);
        const ev = events.find((e) => e.id === evId);
        if (!ev) return { ok: false, code: 'NOT_FOUND', message: 'Event not found.' };

        const perBranch = branches.map((b) => {
          const inMaster = rollMaster.filter(
            (r) => r.event_id === evId && r.branch_id === b.id,
          ).length;
          const regs = registrations.filter((r) => r.event_id === evId && r.branch_id === b.id);
          return {
            branch_id: b.id,
            name: b.name,
            active: b.active,
            sort: b.sort,
            in_master: inMaster,
            registered: regs.length,
            confirmed: regs.filter((r) => r.status === 'confirmed').length,
            waiting: regs.filter((r) => r.status === 'waiting').length,
            attended: regs.filter((r) => Boolean(r.attended_at)).length,
          };
        });

        const unassignedMaster = rollMaster.filter(
          (r) => r.event_id === evId && r.branch_id == null,
        ).length;
        const unassignedRegs = registrations.filter(
          (r) => r.event_id === evId && r.branch_id == null,
        );
        if (unassignedMaster > 0 || unassignedRegs.length > 0) {
          perBranch.push({
            branch_id: null,
            name: 'Unassigned',
            active: false,
            sort: 999999,
            in_master: unassignedMaster,
            registered: unassignedRegs.length,
            confirmed: unassignedRegs.filter((r) => r.status === 'confirmed').length,
            waiting: unassignedRegs.filter((r) => r.status === 'waiting').length,
            attended: unassignedRegs.filter((r) => Boolean(r.attended_at)).length,
          });
        }

        perBranch.sort(
          (a, b) => b.registered - a.registered || a.sort - b.sort || a.name.localeCompare(b.name),
        );

        const totals = perBranch.reduce(
          (acc, item) => ({
            in_master: acc.in_master + item.in_master,
            registered: acc.registered + item.registered,
            confirmed: acc.confirmed + item.confirmed,
            waiting: acc.waiting + item.waiting,
            attended: acc.attended + item.attended,
            limit: ev.pass_limit,
          }),
          { in_master: 0, registered: 0, confirmed: 0, waiting: 0, attended: 0, limit: ev.pass_limit },
        );

        return { ok: true, event_id: evId, branches: perBranch, totals };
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

    siteContent: {
      async getByEvent(eventId) {
        return siteContentByEvent.get(Number(eventId)) ?? null;
      },
      async getForActiveEvent() {
        const ev = events.find((e) => e.is_active);
        return ev ? (siteContentByEvent.get(ev.id) ?? null) : null;
      },
      async listRevisions(eventId) {
        const list = siteRevisionsByEvent.get(Number(eventId)) ?? [];
        return [...list].sort((a, b) => b.version - a.version).slice(0, 20);
      },
      async getRevision(eventId, version) {
        const list = siteRevisionsByEvent.get(Number(eventId)) ?? [];
        return list.find((r) => r.version === Number(version)) ?? null;
      },
      async publish({ eventId, content, admin, action = 'PUBLISH_SITE_CONTENT' }) {
        const evId = Number(eventId);
        if (!events.some((e) => e.id === evId)) {
          return { ok: false, code: 'NOT_FOUND', message: 'Event not found.' };
        }
        const existing = siteContentByEvent.get(evId);
        const revs = siteRevisionsByEvent.get(evId) ?? [];
        const maxRev = revs.reduce((m, r) => Math.max(m, r.version), existing?.version ?? 0);
        const nextVersion = maxRev + 1;
        const now = new Date().toISOString();

        const row = {
          event_id: evId,
          content: structuredClone(content),
          version: nextVersion,
          updated_by: admin.name,
          updated_at: now,
        };
        siteContentByEvent.set(evId, row);

        revs.push({
          id: nextVersion,
          event_id: evId,
          version: nextVersion,
          content: structuredClone(content),
          saved_by: admin.name,
          saved_at: now,
        });
        revs.sort((a, b) => b.version - a.version);
        if (revs.length > 20) revs.length = 20;
        siteRevisionsByEvent.set(evId, revs);

        await appendAudit(admin, action, { event_id: evId, version: nextVersion });
        return {
          ok: true,
          event_id: evId,
          version: nextVersion,
          updated_by: admin.name,
          updated_at: now,
        };
      },
    },

    photoFrames: {
      publicUrl: (p, v = 1) => `/api/test-storage/frames/${p}?v=${v}`,
      putTestBlob(p, buffer, contentType = 'image/webp') {
        frameBlobs.set(p, { buffer, contentType });
      },
      async listActive() {
        return photoFrames
          .filter((f) => f.active)
          .sort((a, b) => a.sort - b.sort || a.id - b.id);
      },
      async listAll() {
        return [...photoFrames].sort((a, b) => a.sort - b.sort || a.id - b.id);
      },
      async countAll() {
        return photoFrames.length;
      },
      async getById(id) {
        return photoFrames.find((f) => f.id === Number(id)) ?? null;
      },
      async insert(row) {
        frameSeq += 1;
        const now = new Date().toISOString();
        const created = { id: frameSeq, created_at: now, updated_at: now, ...row };
        photoFrames.push(created);
        return created;
      },
      async update(id, patch) {
        const found = photoFrames.find((f) => f.id === Number(id));
        if (!found) return null;
        Object.assign(found, patch, { updated_at: new Date().toISOString() });
        return found;
      },
      async remove(id) {
        const idx = photoFrames.findIndex((f) => f.id === Number(id));
        if (idx >= 0) photoFrames.splice(idx, 1);
      },
      async createSignedUpload(p) {
        return { signedUrl: `/api/test-storage/frames/${p}` };
      },
      async downloadObject(p) {
        return frameBlobs.get(p) ?? null;
      },
      async removeObjects(paths) {
        for (const p of paths) frameBlobs.delete(p);
      },
    },

    gallery: {
      publicUrl: (p) => `https://example.supabase.co/storage/v1/object/public/gallery/${p}`,
      pathFromPublicUrl: (u) => u?.split('/gallery/')[1] ?? null,
      seedDeprecatedLink(row) {
        gallerySeq += 1;
        galleryItems.push({
          id: gallerySeq,
          kind: 'link',
          deprecated: true,
          show_on_homepage: false,
          created_at: new Date().toISOString(),
          ...row,
        });
      },
      async listPublic() {
        return galleryItems.filter((g) => g.kind === 'photo' && !g.deprecated);
      },
      async listHomepagePhotos() {
        return galleryItems.filter(
          (g) => g.kind === 'photo' && !g.deprecated && Boolean(g.show_on_homepage),
        );
      },
      async listAll() {
        return [...galleryItems];
      },
      async getById(id) {
        return galleryItems.find((g) => g.id === Number(id)) ?? null;
      },
      async insert(row) {
        gallerySeq += 1;
        const created = {
          id: gallerySeq,
          deprecated: false,
          show_on_homepage: false,
          created_at: new Date().toISOString(),
          ...row,
        };
        galleryItems.push(created);
        return { id: gallerySeq };
      },
      async update(id, patch) {
        const found = galleryItems.find((g) => g.id === Number(id));
        if (found) Object.assign(found, patch);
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
