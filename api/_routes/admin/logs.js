/**
 * GET /api/admin/logs
 * Paginated audit log. Readable by all admins.
 */
import { requireAdmin } from '../../_lib/auth.js';
import { errBody } from '../../_lib/db.js';
import { getAuditPage } from '../../_lib/audit.js';
import { paginationSchema } from '../../_lib/schemas.js';

export default requireAdmin(async function handler(req, res) {
  if (req.method !== 'GET') {
    return res.status(405).json(errBody('METHOD_NOT_ALLOWED', 'Method not allowed.'));
  }

  const parsed = paginationSchema.safeParse(req.query ?? {});
  if (!parsed.success) {
    return res.status(422).json(errBody('VALIDATION_ERROR', parsed.error.errors[0].message));
  }

  try {
    const { rows, total } = await getAuditPage(parsed.data);
    return res.status(200).json({ ok: true, rows, total, page: parsed.data.page, limit: parsed.data.limit });
  } catch (err) {
    console.error('[logs]', err.message);
    return res.status(500).json(errBody('SERVER_ERROR', 'Something went wrong.'));
  }
});
