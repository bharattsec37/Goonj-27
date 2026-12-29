/**
 * frontend/src/lib/api.js
 * Thin fetch wrappers for every /api endpoint.
 * Never throws; returns { ok: true, ...data } or
 * { ok: false, kind: 'offline' | 'server' | 'business', code, message, requestId?, retryable }.
 */

const BASE = ''; // same origin (Vite dev proxy in development, Vercel rewrite in production)

function isBrowserOffline() {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

async function req(method, path, body) {
  // Allow GET requests to proceed through fetch() even when navigator.onLine is false
  // so the Workbox Service Worker can serve cached public site/config/frame responses offline.
  if (method !== 'GET' && isBrowserOffline()) {
    return {
      ok: false,
      kind: 'offline',
      code: 'OFFLINE',
      message: 'You are offline. Reconnect to the internet and try again.',
      retryable: true,
    };
  }

  let res;
  try {
    const opts = {
      method,
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
    };
    if (body !== undefined) opts.body = JSON.stringify(body);
    res = await fetch(BASE + path, opts);
  } catch {
    const offlineNow = isBrowserOffline();
    return {
      ok: false,
      kind: offlineNow ? 'offline' : 'server',
      code: offlineNow ? 'OFFLINE' : 'UNREACHABLE',
      message: offlineNow
        ? 'You are offline. Reconnect to the internet and try again.'
        : 'Could not reach the server. Please wait a moment and retry.',
      retryable: true,
    };
  }

  let json = null;
  try {
    json = await res.json();
  } catch {
    json = null;
  }

  if (!json || typeof json.ok !== 'boolean') {
    return {
      ok: false,
      kind: 'server',
      code: `HTTP_${res.status}`,
      message: 'The server returned an unexpected response. Please try again.',
      requestId: res.headers.get('x-request-id') || undefined,
      retryable: true,
    };
  }

  if (!json.ok) {
    const isServer = res.status >= 500;
    return {
      ...json,
      requestId: json.requestId || res.headers.get('x-request-id') || undefined,
      kind: isServer ? 'server' : 'business',
      retryable: isServer,
    };
  }

  return json;
}

// ── Public endpoints ─────────────────────────────────────────

export function getConfig() {
  return req('GET', '/api/public/config');
}

export function getPublicSite() {
  return req('GET', '/api/public/site');
}

export function register(data) {
  return req('POST', '/api/register', data);
}

export function recover(data) {
  return req('POST', '/api/recover', data);
}

export function pollStatus(token) {
  return req('POST', '/api/status', { token });
}

export function getGallery() {
  return req('GET', '/api/gallery');
}

export function getFrames() {
  return req('GET', '/api/frames');
}

// ── Admin endpoints ──────────────────────────────────────────

export function adminLogin(id, password) {
  return req('POST', '/api/admin/login', { id, password });
}
export function adminLogout() {
  return req('POST', '/api/admin/logout');
}
export function adminMe() {
  return req('GET', '/api/admin/me');
}
export function adminDashboard() {
  return req('GET', '/api/admin/dashboard');
}

// Admins (A1)
export function listAdmins() {
  return req('GET', '/api/admin/admins');
}
export function addAdmin({ id, name }) {
  return req('POST', '/api/admin/admins', { id, name });
}
export function setAdminActive(id, active) {
  return req('PATCH', '/api/admin/admins', { id, active });
}
export function changePassword(new_password) {
  return req('POST', '/api/admin/admins', { new_password });
}
export function changeSuperPassword(new_super_password) {
  return req('POST', '/api/admin/admins', { new_super_password });
}

// Students (A2)
export function listStudents(params = {}) {
  const qs = new URLSearchParams(params).toString();
  return req('GET', `/api/admin/students?${qs}`);
}
export function exportStudents(type, format) {
  return `/api/admin/export?type=${encodeURIComponent(type)}&format=${encodeURIComponent(format)}`;
}

// QR data (A3)
export function listWaiting(params = {}) {
  const qs = new URLSearchParams(params).toString();
  return req('GET', `/api/admin/qr?${qs}`);
}
export function approveOne(reg_id) {
  return req('POST', '/api/admin/qr', { reg_id });
}
export function approveMany(reg_ids) {
  return req('POST', '/api/admin/qr', { reg_ids });
}
export function setPassLimit(event_id, pass_limit) {
  return req('PATCH', '/api/admin/qr', { event_id, pass_limit });
}
export function resetPass(roll_no, event_id) {
  return req('DELETE', '/api/admin/qr', { roll_no, event_id });
}

// Roll master (A3)
export function listRollMaster(params = {}) {
  const qs = new URLSearchParams(params).toString();
  return req('GET', `/api/admin/roll-master?${qs}`);
}
export function addRollOne(data) {
  return req('POST', '/api/admin/roll-master', data);
}
export function deleteRollOne(roll_no, event_id, branch_id) {
  return req('DELETE', '/api/admin/roll-master', {
    roll_no,
    ...(event_id ? { event_id } : {}),
    ...(branch_id ? { branch_id } : {}),
  });
}
export function deleteRollAll(event_id) {
  return req('DELETE', '/api/admin/roll-master', { all: true, event_id, confirm: 'DELETE ALL' });
}

// Gallery (A4) & Event Photo Drive (F5)
export function listGalleryAdmin() {
  return req('GET', '/api/admin/gallery');
}
export function requestPhotoUpload(data) {
  return req('POST', '/api/admin/gallery', { kind: 'photo', ...data });
}
export function toggleGalleryHomepagePhoto(id, show_on_homepage) {
  return req('PATCH', '/api/admin/gallery', { id, show_on_homepage });
}
export function deleteGalleryItem(id) {
  return req('DELETE', '/api/admin/gallery', { id });
}
export function getPhotoDriveAdmin() {
  return req('GET', '/api/admin/drive');
}
export function updatePhotoDriveAdmin({ upload_drive_url, main_drive_url }) {
  return req('PUT', '/api/admin/drive', { upload_drive_url, main_drive_url });
}

// Logs (A6)
export function listLogs(params = {}) {
  const qs = new URLSearchParams(params).toString();
  return req('GET', `/api/admin/logs?${qs}`);
}

// Event (A7 + edit details)
export function getActiveEvent() {
  return req('GET', '/api/admin/event');
}
export function toggleRegistration(event_id, registration_open) {
  return req('PATCH', '/api/admin/event', { event_id, registration_open });
}
export function updateEventDetails(event_id, details) {
  return req('PATCH', '/api/admin/event', { event_id, ...details });
}
export function startNewEvent(data) {
  return req('POST', '/api/admin/event', data);
}

// Branches manager & branch-wise student data (F1 / F2)
export function listBranchesAdmin() {
  return req('GET', '/api/admin/branches');
}
export function addBranch(name) {
  return req('POST', '/api/admin/branches', { name });
}
export function updateBranch(id, patch) {
  return req('PATCH', '/api/admin/branches', { id, ...patch });
}
export function reorderBranches(order) {
  return req('PATCH', '/api/admin/branches', { order });
}
export function getBranchStats(event_id) {
  const qs = event_id ? `?event_id=${encodeURIComponent(event_id)}` : '';
  return req('GET', `/api/admin/stats/branches${qs}`);
}
export function listBranchStudents(branchId, params = {}) {
  const qs = new URLSearchParams(params).toString();
  return req('GET', `/api/admin/branches/${encodeURIComponent(branchId)}/students?${qs}`);
}
export function downloadBranchTemplate(branchId) {
  return `/api/admin/branches/${encodeURIComponent(branchId)}/template`;
}
export function importBranchStudentsBatch(branchId, payload) {
  return req('POST', `/api/admin/branches/${encodeURIComponent(branchId)}/import`, payload);
}
export function previewBranchConflicts(branchId, rolls, event_id) {
  return req('POST', `/api/admin/branches/${encodeURIComponent(branchId)}/preview-conflicts`, {
    rolls,
    ...(event_id ? { event_id } : {}),
  });
}
export function finalizeBranchReplace(branchId, import_id, event_id) {
  return req('POST', `/api/admin/branches/${encodeURIComponent(branchId)}/import/finalize`, {
    import_id,
    ...(event_id ? { event_id } : {}),
  });
}
export function deleteBranchStudentOne(branchId, roll_no, event_id) {
  return req('DELETE', `/api/admin/branches/${encodeURIComponent(branchId)}/students`, {
    roll_no,
    ...(event_id ? { event_id } : {}),
  });
}
export function clearBranchStudents(branchId, event_id) {
  return req('DELETE', `/api/admin/branches/${encodeURIComponent(branchId)}/students`, {
    all: true,
    confirm: 'DELETE BRANCH DATA',
    ...(event_id ? { event_id } : {}),
  });
}

// Photo Booth frames (F4 — Super Admin)
export function listFramesAdmin() {
  return req('GET', '/api/admin/frames');
}
export function createPhotoFrame(data) {
  return req('POST', '/api/admin/frames', data);
}
export function replacePhotoFrame(id, data) {
  return req('PUT', `/api/admin/frames/${encodeURIComponent(id)}`, data);
}
export function updatePhotoFrame(id, patch) {
  return req('PATCH', '/api/admin/frames', { id, ...patch });
}
export function reorderPhotoFrames(order) {
  return req('PATCH', '/api/admin/frames', { order });
}
export function deletePhotoFrame(id) {
  return req('DELETE', '/api/admin/frames', { id, confirm: 'DELETE FRAME' });
}

// Homepage Content Management (F6)
export function getAdminSite() {
  return req('GET', '/api/admin/site');
}
export function publishAdminSite(content) {
  return req('PUT', '/api/admin/site', content);
}
export function listSiteRevisions() {
  return req('GET', '/api/admin/site/revisions');
}
export function revertAdminSite(version) {
  return req('POST', '/api/admin/site/revert', { version });
}
export function resetAdminSite() {
  return req('POST', '/api/admin/site/reset', { confirm: 'RESET HOMEPAGE' });
}

// Backup
export function downloadBackup(event_id) {
  return event_id ? `/api/admin/backup?event_id=${encodeURIComponent(event_id)}` : '/api/admin/backup';
}
