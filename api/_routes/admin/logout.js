/**
 * POST /api/admin/logout
 * Clears the admin session cookie and writes an audit entry.
 */
import { clearAdminCookie, verifyAdminCookie } from '../../_lib/auth.js';
import { appendAudit } from '../../_lib/audit.js';
import { errBody } from '../../_lib/db.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json(errBody('METHOD_NOT_ALLOWED', 'Method not allowed.'));
  }

  const payload = await verifyAdminCookie(req);
  if (payload) {
    await appendAudit(
      { id: payload.id, name: payload.name },
      'ADMIN_LOGOUT',
      {}
    ).catch(() => {}); // don't block logout on audit failure
  }

  clearAdminCookie(res, req);
  return res.status(200).json({ ok: true });
}
