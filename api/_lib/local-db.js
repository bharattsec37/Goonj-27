/**
 * api/_lib/local-db.js
 * Local-only mock database & RPC engine for running `npm run dev` / `npm run preview`
 * out of the box before `.env` Supabase credentials are configured.
 *
 * NEVER active on Vercel (`process.env.VERCEL` disables this module completely).
 */
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import bcrypt from 'bcryptjs';

const DB_FILE = path.resolve(process.cwd(), '.local-dev-db.json');
const UPLOAD_DIR = path.resolve(process.cwd(), 'public', 'local-uploads');

let _state = null;
let _announced = false;

function normalizeRoll(raw) {
  return String(raw ?? '').trim().replace(/\s+/g, '').toUpperCase();
}

function normalizeName(raw) {
  return String(raw ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
}

function createInitialState() {
  const rolls = [
    { event_id: 1, roll_no: '123456', name: 'Priya Sharma' },
    { event_id: 1, roll_no: '234567', name: 'Rahul Kumar' },
    { event_id: 1, roll_no: '345678', name: 'Ananya Singh' },
    { event_id: 1, roll_no: '456789', name: null },
    { event_id: 1, roll_no: 'NONAME01', name: null },
  ];
  for (let i = 1; i <= 600; i++) {
    rolls.push({
      event_id: 1,
      roll_no: `TEST${String(i).padStart(4, '0')}`,
      name: `Student ${i}`,
    });
  }

  return {
    seq: { events: 1, branches: 6, admin_logins: 0, gallery_items: 0, audit_log: 0 },
    tables: {
      events: [
        {
          id: 1,
          name: 'Goonj 2025 — Around the World',
          event_date: '2025-02-15',
          venue: 'College Auditorium, Main Campus',
          pass_limit: 500,
          registration_open: true,
          is_active: true,
          created_at: new Date().toISOString(),
        },
      ],
      branches: [
        { id: 1, name: 'Computer Science',       sort: 1 },
        { id: 2, name: 'Information Technology', sort: 2 },
        { id: 3, name: 'Electronics & TC',       sort: 3 },
        { id: 4, name: 'Mechanical',             sort: 4 },
        { id: 5, name: 'Civil',                  sort: 5 },
        { id: 6, name: 'First Year Engineering', sort: 6 },
      ],
      roll_master: rolls,
      registrations: [],
      admins: [
        {
          id: 'SUPER01',
          name: 'Super Admin',
          is_super: true,
          active: true,
          created_at: new Date().toISOString(),
          last_login: null,
          last_seen: null,
        },
      ],
      settings: [
        {
          key: 'admin_password_hash',
          value: bcrypt.hashSync('admin1234', 10),
        },
      ],
      admin_logins: [],
      gallery_items: [],
      audit_log: [],
      recover_attempts: [],
    },
  };
}

function loadState() {
  if (_state) return _state;
  try {
    if (fs.existsSync(DB_FILE)) {
      _state = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
    }
  } catch {
    _state = null;
  }
  if (!_state || !_state.tables) {
    _state = createInitialState();
    saveState();
  }
  if (!_announced) {
    _announced = true;
    console.log(
      '\n  [Goonj Local Dev] Running with local mock DB (.local-dev-db.json)\n' +
      '  • Admin login : ID = SUPER01  |  Password = admin1234\n' +
      '  • Sample rolls: 123456 (Priya Sharma), 234567 (Rahul Kumar), 345678 (Ananya Singh)\n' +
      '  • Add SUPABASE_URL & SUPABASE_SERVICE_ROLE_KEY to .env to connect to live Supabase.\n'
    );
  }
  return _state;
}

let _saveTimer = null;
function saveState() {
  if (!_state) return;
  clearTimeout(_saveTimer);
  _saveTimer = setTimeout(() => {
    try {
      fs.writeFileSync(DB_FILE, JSON.stringify(_state, null, 2), 'utf8');
    } catch {}
  }, 50);
}

function pickCols(row, cols) {
  if (!cols || cols.trim() === '*') return { ...row };
  const keys = cols.split(',').map(s => s.trim()).filter(Boolean);
  const out = {};
  for (const k of keys) out[k] = row[k];
  return out;
}

function matchIlike(val, pattern) {
  const s = String(val ?? '').toLowerCase();
  const p = String(pattern ?? '').toLowerCase();
  const clean = p.replace(/^%|%$/g, '');
  if (p.startsWith('%') && p.endsWith('%')) return s.includes(clean);
  if (p.startsWith('%')) return s.endsWith(clean);
  if (p.endsWith('%')) return s.startsWith(clean);
  return s === clean;
}

class LocalQueryBuilder {
  constructor(tableName) {
    this.tableName = tableName;
    this.op = 'select';
    this.selectCols = '*';
    this.selectOpts = {};
    this.payload = null;
    this.filters = [];
    this.orderBy = null;
    this.rangeBounds = null;
    this.limitCount = null;
    this.wantSingle = false;
    this.returnSelectCols = null;
  }

  select(cols = '*', opts = {}) {
    if (this.op === 'insert' || this.op === 'update') {
      this.returnSelectCols = cols;
    } else {
      this.op = 'select';
      this.selectCols = cols;
      this.selectOpts = opts || {};
    }
    return this;
  }

  insert(rowsOrObj) {
    this.op = 'insert';
    this.payload = rowsOrObj;
    return this;
  }

  update(patch) {
    this.op = 'update';
    this.payload = patch;
    return this;
  }

  upsert(rowObj) {
    this.op = 'upsert';
    this.payload = rowObj;
    return this;
  }

  delete(opts = {}) {
    this.op = 'delete';
    this.selectOpts = opts || {};
    return this;
  }

  eq(col, val) {
    this.filters.push(row => String(row[col]) === String(val));
    return this;
  }

  not(col, operator, val) {
    if (operator === 'is' && val === null) {
      this.filters.push(row => row[col] !== null && row[col] !== undefined);
    }
    return this;
  }

  ilike(col, pattern) {
    this.filters.push(row => matchIlike(row[col], pattern));
    return this;
  }

  or(expr) {
    // e.g. "name.ilike.%q%,roll_no.ilike.%q%"
    const parts = expr.split(',').map(s => s.trim()).filter(Boolean);
    this.filters.push(row =>
      parts.some(part => {
        const idx1 = part.indexOf('.');
        const idx2 = part.indexOf('.', idx1 + 1);
        if (idx1 < 0 || idx2 < 0) return false;
        const col = part.slice(0, idx1);
        const op = part.slice(idx1 + 1, idx2);
        const pat = part.slice(idx2 + 1);
        if (op === 'ilike') return matchIlike(row[col], pat);
        if (op === 'eq') return String(row[col]) === pat;
        return false;
      })
    );
    return this;
  }

  order(col, { ascending = true } = {}) {
    this.orderBy = { col, ascending };
    return this;
  }

  range(from, to) {
    this.rangeBounds = [from, to];
    return this;
  }

  limit(n) {
    this.limitCount = n;
    return this;
  }

  single() {
    this.wantSingle = true;
    return this;
  }

  _exec() {
    const state = loadState();
    const table = state.tables[this.tableName];
    if (!table) {
      return { data: null, error: { message: `Unknown table ${this.tableName}` } };
    }

    const matches = row => this.filters.every(fn => fn(row));

    if (this.op === 'select') {
      let rows = table.filter(matches);
      const totalCount = rows.length;

      if (this.orderBy) {
        const { col, ascending } = this.orderBy;
        rows = [...rows].sort((a, b) => {
          const av = a[col] ?? '';
          const bv = b[col] ?? '';
          if (av < bv) return ascending ? -1 : 1;
          if (av > bv) return ascending ? 1 : -1;
          return 0;
        });
      }

      if (this.rangeBounds) {
        rows = rows.slice(this.rangeBounds[0], this.rangeBounds[1] + 1);
      } else if (this.limitCount !== null) {
        rows = rows.slice(0, this.limitCount);
      }

      if (this.selectOpts.head) {
        return { data: null, count: totalCount, error: null };
      }

      const mapped = rows.map(r => pickCols(r, this.selectCols));
      if (this.wantSingle) {
        if (mapped.length === 0) {
          return { data: null, error: { code: 'PGRST116', message: 'No rows found' } };
        }
        return { data: mapped[0], error: null };
      }

      const res = { data: mapped, error: null };
      if (this.selectOpts.count === 'exact') res.count = totalCount;
      return res;
    }

    if (this.op === 'insert') {
      const items = Array.isArray(this.payload) ? this.payload : [this.payload];
      const inserted = [];

      for (const item of items) {
        const row = { ...item };

        // Unique constraints
        if (this.tableName === 'roll_master') {
          const dup = table.find(r => Number(r.event_id) === Number(row.event_id) && r.roll_no === row.roll_no);
          if (dup) return { data: null, error: { code: '23505', message: 'Duplicate roll_no' } };
        }
        if (this.tableName === 'admins') {
          const dup = table.find(r => r.id === row.id);
          if (dup) return { data: null, error: { code: '23505', message: 'Duplicate admin id' } };
        }

        if (row.id === undefined) {
          if (this.tableName === 'registrations') {
            row.id = crypto.randomUUID();
          } else if (state.seq[this.tableName] !== undefined) {
            state.seq[this.tableName] += 1;
            row.id = state.seq[this.tableName];
          }
        }
        if (this.tableName === 'audit_log' || this.tableName === 'admin_logins') {
          if (!row.at) row.at = new Date().toISOString();
        } else if (
          ['events', 'registrations', 'admins', 'gallery_items'].includes(this.tableName) &&
          !row.created_at
        ) {
          row.created_at = new Date().toISOString();
        }

        table.push(row);
        inserted.push(this.returnSelectCols ? pickCols(row, this.returnSelectCols) : { ...row });
      }

      saveState();
      if (this.wantSingle) return { data: inserted[0] ?? null, error: null };
      return { data: inserted, error: null };
    }

    if (this.op === 'update') {
      const updated = [];
      for (const row of table) {
        if (matches(row)) {
          Object.assign(row, this.payload);
          updated.push(this.returnSelectCols ? pickCols(row, this.returnSelectCols) : { ...row });
        }
      }
      saveState();
      if (this.wantSingle) return { data: updated[0] ?? null, error: null };
      return { data: updated, error: null };
    }

    if (this.op === 'upsert') {
      const items = Array.isArray(this.payload) ? this.payload : [this.payload];
      for (const item of items) {
        if (this.tableName === 'settings') {
          const existing = table.find(r => r.key === item.key);
          if (existing) Object.assign(existing, item);
          else table.push({ ...item });
        } else {
          const existing = table.find(r => r.id !== undefined && r.id === item.id);
          if (existing) Object.assign(existing, item);
          else table.push({ ...item });
        }
      }
      saveState();
      return { data: items, error: null };
    }

    if (this.op === 'delete') {
      const before = table.length;
      state.tables[this.tableName] = table.filter(r => !matches(r));
      const deletedCount = before - state.tables[this.tableName].length;
      saveState();
      return { data: null, count: deletedCount, error: null };
    }

    return { data: null, error: null };
  }

  then(onFulfilled, onRejected) {
    return Promise.resolve().then(() => this._exec()).then(onFulfilled, onRejected);
  }
}

export function localRpc(fnName, params = {}) {
  const state = loadState();
  const T = state.tables;

  if (fnName === 'register_student') {
    const eventId = Number(params.p_event_id);
    const roll = normalizeRoll(params.p_roll_no);
    const ev = T.events.find(e => Number(e.id) === eventId && e.is_active);

    if (!ev) {
      return { ok: false, code: 'REGISTRATION_CLOSED', message: 'Registration is not available right now.' };
    }
    if (!ev.registration_open) {
      return { ok: false, code: 'REGISTRATION_CLOSED', message: 'Registration is closed.' };
    }

    const inMaster = T.roll_master.some(r => Number(r.event_id) === eventId && r.roll_no === roll);
    if (!inMaster) {
      return { ok: false, code: 'ROLL_NOT_FOUND', message: 'Roll no. not found. Check your ID card or contact the committee.' };
    }

    const existing = T.registrations.some(r => Number(r.event_id) === eventId && r.roll_no === roll);
    if (existing) {
      return { ok: false, code: 'ALREADY_REGISTERED', message: 'This roll number is already registered.' };
    }

    const confirmedCount = T.registrations.filter(r => Number(r.event_id) === eventId && r.status === 'confirmed').length;
    const status = confirmedCount < ev.pass_limit ? 'confirmed' : 'waiting';
    const token = crypto.randomBytes(16).toString('hex');

    T.registrations.push({
      id: crypto.randomUUID(),
      event_id: eventId,
      name: String(params.p_name ?? '').trim(),
      branch: params.p_branch,
      roll_no: roll,
      pass_token: token,
      status,
      created_at: new Date().toISOString(),
      approved_by: null,
      approved_at: null,
      attended_at: null,
      attended_by: null,
    });
    saveState();
    return { ok: true, status, pass_token: token };
  }

  if (fnName === 'recover_pass') {
    const eventId = Number(params.p_event_id);
    const roll = normalizeRoll(params.p_roll_no);
    const nameNorm = normalizeName(params.p_name);
    const FIFTEEN_MIN = 15 * 60 * 1000;

    let att = T.recover_attempts.find(a => a.roll_no === roll && Number(a.event_id) === eventId);
    if (att) {
      if (Date.now() - new Date(att.window_start).getTime() > FIFTEEN_MIN) {
        att.fails = 0;
        att.window_start = new Date().toISOString();
      } else if (att.fails >= 5) {
        return { ok: false, code: 'RECOVER_LOCKED', message: 'Too many wrong attempts. Please wait 15 minutes and try again.' };
      }
    }

    const master = T.roll_master.find(r => Number(r.event_id) === eventId && r.roll_no === roll);
    if (!master) {
      return { ok: false, code: 'ROLL_NOT_FOUND', message: 'Roll no. not found. Check your ID card or contact the committee.' };
    }
    if (!master.name) {
      return { ok: false, code: 'NO_MASTER_NAME', message: 'Contact the committee desk to reset your pass.' };
    }

    if (normalizeName(master.name) !== nameNorm) {
      if (!att) {
        att = { roll_no: roll, event_id: eventId, fails: 1, window_start: new Date().toISOString() };
        T.recover_attempts.push(att);
      } else {
        att.fails += 1;
      }
      saveState();
      return { ok: false, code: 'NAME_MISMATCH', message: 'Name does not match our records. Check spelling or contact the committee.' };
    }

    if (att) att.fails = 0;
    const reg = T.registrations.find(r => Number(r.event_id) === eventId && r.roll_no === roll);
    saveState();

    if (!reg) {
      return { ok: false, code: 'NOT_REGISTERED', message: 'No registration found for this roll number.' };
    }

    return {
      ok: true,
      pass_token: reg.pass_token,
      name: reg.name,
      branch: reg.branch,
      roll_no: reg.roll_no,
      status: reg.status,
    };
  }

  if (fnName === 'approve_waiting') {
    const reg = T.registrations.find(r => r.id === params.p_reg_id);
    if (!reg) return { ok: false, code: 'NOT_FOUND', message: 'Registration not found.' };
    if (reg.status === 'confirmed') return { ok: false, code: 'ALREADY_CONFIRMED', message: 'Already confirmed.' };

    reg.status = 'confirmed';
    reg.approved_by = params.p_admin_id;
    reg.approved_at = new Date().toISOString();

    state.seq.audit_log += 1;
    T.audit_log.push({
      id: state.seq.audit_log,
      at: new Date().toISOString(),
      admin_id: params.p_admin_id,
      admin_name: params.p_admin_name,
      action: 'APPROVE_WAITING',
      detail: { reg_id: params.p_reg_id, roll_no: reg.roll_no, name: reg.name },
    });
    saveState();
    return { ok: true };
  }

  if (fnName === 'mark_attended') {
    const reg = T.registrations.find(r => r.pass_token === params.p_token);
    if (!reg) return { ok: false, code: 'INVALID_QR', message: 'QR code not recognised.' };
    if (reg.status === 'waiting') {
      return {
        ok: false,
        code: 'NOT_CONFIRMED',
        message: 'This pass is on the waiting list and has not been confirmed.',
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
    reg.attended_by = params.p_admin_id;

    state.seq.audit_log += 1;
    T.audit_log.push({
      id: state.seq.audit_log,
      at: new Date().toISOString(),
      admin_id: params.p_admin_id,
      admin_name: params.p_admin_name,
      action: 'MARK_ATTENDED',
      detail: { token: String(params.p_token).slice(0, 8) + '…', roll_no: reg.roll_no, name: reg.name },
    });
    saveState();
    return { ok: true, name: reg.name, roll_no: reg.roll_no, branch: reg.branch };
  }

  if (fnName === 'lookup_pass') {
    const reg = T.registrations.find(r => r.pass_token === params.p_token);
    if (!reg) return { ok: false, code: 'NOT_FOUND' };
    return {
      ok: true,
      status: reg.status,
      name: reg.name,
      roll_no: reg.roll_no,
      branch: reg.branch,
      attended_at: reg.attended_at,
      attended_by: reg.attended_by,
    };
  }

  if (fnName === 'set_pass_limit') {
    const ev = T.events.find(e => Number(e.id) === Number(params.p_event_id));
    if (!ev) return { ok: false, code: 'NOT_FOUND', message: 'Event not found.' };
    if (Number(params.p_limit) < ev.pass_limit) {
      return { ok: false, code: 'LIMIT_DECREASE', message: 'Limit can only be increased, not decreased.' };
    }
    const oldLimit = ev.pass_limit;
    ev.pass_limit = Number(params.p_limit);

    state.seq.audit_log += 1;
    T.audit_log.push({
      id: state.seq.audit_log,
      at: new Date().toISOString(),
      admin_id: params.p_admin_id,
      admin_name: params.p_admin_name,
      action: 'SET_PASS_LIMIT',
      detail: { old: oldLimit, new: ev.pass_limit, event_id: ev.id },
    });
    saveState();
    return { ok: true, limit: ev.pass_limit };
  }

  if (fnName === 'reset_pass') {
    const eventId = Number(params.p_event_id);
    const roll = normalizeRoll(params.p_roll_no);
    const idx = T.registrations.findIndex(r => Number(r.event_id) === eventId && r.roll_no === roll);
    if (idx === -1) {
      return { ok: false, code: 'NOT_FOUND', message: 'No registration found for this roll number.' };
    }
    const [removed] = T.registrations.splice(idx, 1);
    T.recover_attempts = T.recover_attempts.filter(a => !(a.roll_no === roll && Number(a.event_id) === eventId));

    state.seq.audit_log += 1;
    T.audit_log.push({
      id: state.seq.audit_log,
      at: new Date().toISOString(),
      admin_id: params.p_admin_id,
      admin_name: params.p_admin_name,
      action: 'RESET_PASS',
      detail: { roll_no: roll, name: removed.name, event_id: eventId },
    });
    saveState();
    return { ok: true };
  }

  throw new Error(`Unknown RPC: ${fnName}`);
}

export function getLocalDb() {
  loadState();
  return {
    from(tableName) {
      return new LocalQueryBuilder(tableName);
    },
    async rpc(fnName, params) {
      try {
        const data = localRpc(fnName, params);
        return { data, error: null };
      } catch (err) {
        return { data: null, error: err };
      }
    },
    storage: {
      from() {
        return {
          async createSignedUploadUrl(relPath) {
            return {
              data: { signedUrl: `/api/__local_upload?path=${encodeURIComponent(relPath)}` },
              error: null,
            };
          },
          async remove(paths) {
            for (const rel of paths) {
              const safe = path.normalize(rel).replace(/^(\.\.(\/|\\|$))+/, '');
              const full = path.join(UPLOAD_DIR, safe);
              try { if (fs.existsSync(full)) fs.unlinkSync(full); } catch {}
            }
            return { data: paths, error: null };
          },
        };
      },
    },
  };
}

export async function handleLocalUpload(req, res) {
  if (process.env.VERCEL) {
    return res.status(404).json({ ok: false, code: 'NOT_FOUND' });
  }
  if (req.method !== 'PUT') {
    return res.status(405).json({ ok: false, code: 'METHOD_NOT_ALLOWED' });
  }
  const relPath = String(req.query?.path || '');
  if (!relPath) {
    return res.status(400).json({ ok: false, code: 'MISSING_PATH' });
  }
  const safe = path.normalize(relPath).replace(/^(\.\.(\/|\\|$))+/, '');
  const dest = path.join(UPLOAD_DIR, safe);
  fs.mkdirSync(path.dirname(dest), { recursive: true });

  const buf = req.rawBody instanceof Buffer
    ? req.rawBody
    : Buffer.from(typeof req.body === 'string' ? req.body : '');
  fs.writeFileSync(dest, buf);
  return res.status(200).json({ ok: true });
}
