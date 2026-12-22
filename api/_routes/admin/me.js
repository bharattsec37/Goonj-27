/**
 * GET /api/admin/me
 * Returns the current admin's profile. Also refreshes last_seen.
 * Protected by requireAdmin middleware.
 */
import { requireAdmin } from '../../_lib/auth.js';
import { errBody } from '../../_lib/db.js';

export default requireAdmin(async function handler(req, res) {
  if (req.method !== 'GET') {
    return res.status(405).json(errBody('METHOD_NOT_ALLOWED', 'Method not allowed.'));
  }

  // req.admin is set by requireAdmin
  const { id, name, is_super } = req.admin;
  return res.status(200).json({ ok: true, id, name, is_super });
});
