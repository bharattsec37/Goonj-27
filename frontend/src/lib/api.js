/**
 * src/lib/api.js
 * Thin fetch wrappers for every public /api endpoint.
 * Always returns { ok: boolean, ...data } — never throws.
 * Admin calls are in a separate section and always send credentials.
 */

const BASE = '';  // same origin; Vercel proxies /api/* to serverless functions

async function req(method, path, body) {
  try {
    const opts = {
      method,
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
    };
    if (body !== undefined) opts.body = JSON.stringify(body);

    const res = await fetch(BASE + path, opts);
    let json = null;
    try { json = await res.json(); } catch { json = null; }

    if (!json || typeof json.ok !== 'boolean') {
      return {
        ok: false,
        code: !res.ok ? 'HTTP_' + res.status : 'INVALID_RESPONSE',
        message: json?.message || 'Server error. Please try again.',
      };
    }
    return json;
  } catch {
    return { ok: false, code: 'NETWORK_ERROR', message: 'No network. Check your connection and try again.' };
  }
}

// ── Public endpoints ─────────────────────────────────────────

/** GET /api/public/config — active event + branches */
export async function getConfig() {
  return req('GET', '/api/public/config');
}

/**
 * POST /api/register
 * @param {{ event_id, name, branch, roll_no }} data
 */
export async function register(data) {
  return req('POST', '/api/register', data);
}

/**
 * POST /api/recover
 * @param {{ roll_no, name, event_id }} data
 */
export async function recover(data) {
  return req('POST', '/api/recover', data);
}

/**
 * POST /api/status — poll pass status
 * @param {string} token
 */
export async function pollStatus(token) {
  return req('POST', '/api/status', { token });
}

/** GET /api/gallery */
export async function getGallery() {
  return req('GET', '/api/gallery');
}

// ── Admin endpoints (cookie sent automatically via credentials) ───

export async function adminLogin(id, password) {
  return req('POST', '/api/admin/login', { id, password });
}
export async function adminLogout() {
  return req('POST', '/api/admin/logout');
}
export async function adminMe() {
  return req('GET', '/api/admin/me');
}
export async function adminDashboard() {
  return req('GET', '/api/admin/dashboard');
}

// Admins (A1)
export async function listAdmins() {
  return req('GET', '/api/admin/admins');
}
export async function addAdmin(data) {
  return req('POST', '/api/admin/admins', data);
}
export async function setAdminActive(id, active) {
  return req('PATCH', '/api/admin/admins', { id, active });
}
export async function changePassword(new_password) {
  return req('POST', '/api/admin/admins', { new_password });
}

// Students (A2)
export async function listStudents(params = {}) {
  const qs = new URLSearchParams(params).toString();
  return req('GET', `/api/admin/students?${qs}`);
}
export async function exportStudents(type, format) {
  // Returns a redirect URL for file download — handled directly in UI
  return `/api/admin/export?type=${type}&format=${format}`;
}

// QR data (A3)
export async function listWaiting(params = {}) {
  const qs = new URLSearchParams(params).toString();
  return req('GET', `/api/admin/qr?${qs}`);
}
export async function approveOne(reg_id) {
  return req('POST', '/api/admin/qr', { reg_id });
}
export async function approveMany(reg_ids) {
  return req('POST', '/api/admin/qr', { reg_ids });
}
export async function setPassLimit(event_id, pass_limit) {
  return req('PATCH', '/api/admin/qr', { event_id, pass_limit });
}
export async function resetPass(roll_no, event_id) {
  return req('DELETE', '/api/admin/qr', { roll_no, event_id });
}

// Roll master (A3)
export async function listRollMaster(params = {}) {
  const qs = new URLSearchParams(params).toString();
  return req('GET', `/api/admin/roll-master?${qs}`);
}
export async function addRollOne(data) {
  return req('POST', '/api/admin/roll-master', data);
}
export async function addRollBulk(rows, event_id) {
  return req('POST', '/api/admin/roll-master', { rows, event_id });
}
export async function deleteRollOne(roll_no, event_id) {
  return req('DELETE', '/api/admin/roll-master', { roll_no, event_id });
}
export async function deleteRollAll(event_id) {
  return req('DELETE', '/api/admin/roll-master', { all: true, event_id, confirm: 'DELETE ALL' });
}

// Gallery (A4)
export async function listGalleryAdmin() {
  return req('GET', '/api/admin/gallery');
}
export async function addGalleryLink(data) {
  return req('POST', '/api/admin/gallery', { kind: 'link', ...data });
}
export async function requestPhotoUpload(data) {
  return req('POST', '/api/admin/gallery', { kind: 'photo', ...data });
}
export async function deleteGalleryItem(id) {
  return req('DELETE', '/api/admin/gallery', { id });
}

// Logs (A6)
export async function listLogs(params = {}) {
  const qs = new URLSearchParams(params).toString();
  return req('GET', `/api/admin/logs?${qs}`);
}

// Event (A7)
export async function getActiveEvent() {
  return req('GET', '/api/admin/event');
}
export async function toggleRegistration(event_id, registration_open) {
  return req('PATCH', '/api/admin/event', { event_id, registration_open });
}
export async function startNewEvent(data) {
  return req('POST', '/api/admin/event', data);
}

// Backup
export async function downloadBackup(event_id) {
  return event_id
    ? `/api/admin/backup?event_id=${event_id}`
    : '/api/admin/backup';
}
