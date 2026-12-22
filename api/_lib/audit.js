/**
 * api/_lib/audit.js
 * Writes to the audit_log table. Used by every admin write endpoint (R8).
 */
import { getDb } from './db.js';

/**
 * Append one audit entry. Fire-and-forget is fine for most calls;
 * call with await where you need to guarantee the write before responding.
 *
 * @param {{ id: string, name: string }} admin
 * @param {string} action  - short uppercase constant e.g. 'APPROVE_WAITING'
 * @param {object} detail  - arbitrary JSON, keep small
 */
export async function appendAudit(admin, action, detail = {}) {
  const db = getDb();
  const { error } = await db.from('audit_log').insert({
    admin_id:   admin.id,
    admin_name: admin.name,
    action,
    detail,
  });
  if (error) {
    // Log to Vercel function output but don't crash the response
    console.error('[audit]', action, error.message);
  }
}

/**
 * Fetch a page of audit log entries, newest first.
 * @param {{ page?: number, limit?: number, q?: string }} opts
 * @returns {Promise<{ rows: object[], total: number }>}
 */
export async function getAuditPage({ page = 1, limit = 50, q } = {}) {
  const db = getDb();
  const from = (page - 1) * limit;
  const to   = from + limit - 1;

  let query = db
    .from('audit_log')
    .select('*', { count: 'exact' })
    .order('at', { ascending: false })
    .range(from, to);

  if (q) {
    query = query.or(`action.ilike.%${q}%,admin_name.ilike.%${q}%`);
  }

  const { data, count, error } = await query;
  if (error) throw error;
  return { rows: data ?? [], total: count ?? 0 };
}
