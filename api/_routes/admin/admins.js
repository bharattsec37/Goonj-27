/**
 * /api/admin/admins
 *
 * GET    — list all admins (any admin)
 * POST   — add new admin (super only)
 * PATCH  — deactivate/reactivate an admin OR change common password (super only)
 * DELETE — deactivate an admin (super only, alias for PATCH active=false)
 */
import { requireAdmin, requireSuper, hashPassword } from '../../_lib/auth.js';
import { getDb, errBody } from '../../_lib/db.js';
import { appendAudit } from '../../_lib/audit.js';
import { addAdminSchema, changePasswordSchema } from '../../_lib/schemas.js';

export default requireAdmin(async function handler(req, res) {
  const db = getDb();

  // ── GET: list admins ─────────────────────────────────────
  if (req.method === 'GET') {
    const { data, error } = await db
      .from('admins')
      .select('id, name, is_super, active, created_at, last_login, last_seen')
      .order('created_at', { ascending: true });

    if (error) return res.status(500).json(errBody('DB_ERROR', error.message));

    // Mark online-now: last_seen within last 10 minutes
    const TEN_MIN = 10 * 60 * 1000;
    const now = Date.now();
    const rows = (data ?? []).map(a => ({
      ...a,
      online_now: a.last_seen ? (now - new Date(a.last_seen).getTime()) < TEN_MIN : false,
    }));

    return res.status(200).json({ ok: true, admins: rows });
  }

  // Everything below is super-only (R10)
  if (!req.admin.is_super) {
    return res.status(403).json(errBody('FORBIDDEN', 'Super Admin access required.'));
  }

  // ── POST: add new admin ──────────────────────────────────
  if (req.method === 'POST') {
    const body = req.body ?? {};

    // Distinguish add-admin vs change-password by presence of fields
    if ('new_password' in body) {
      // Change common password
      const parsed = changePasswordSchema.safeParse(body);
      if (!parsed.success) {
        return res.status(422).json(errBody('VALIDATION_ERROR', parsed.error.errors[0].message));
      }

      const hash = await hashPassword(parsed.data.new_password);
      const { error } = await db
        .from('settings')
        .upsert({ key: 'admin_password_hash', value: hash });

      if (error) return res.status(500).json(errBody('DB_ERROR', error.message));

      await appendAudit(req.admin, 'CHANGE_PASSWORD', {});
      return res.status(200).json({ ok: true });
    }

    // Add admin
    const parsed = addAdminSchema.safeParse(body);
    if (!parsed.success) {
      return res.status(422).json(errBody('VALIDATION_ERROR', parsed.error.errors[0].message));
    }

    const { id, name, is_super } = parsed.data;

    // Check duplicate
    const { data: existing } = await db.from('admins').select('id').eq('id', id).single();
    if (existing) {
      return res.status(409).json(errBody('DUPLICATE_ID', `Admin ID "${id}" already exists.`));
    }

    const { error } = await db.from('admins').insert({ id, name, is_super, active: true });
    if (error) return res.status(500).json(errBody('DB_ERROR', error.message));

    await appendAudit(req.admin, 'ADD_ADMIN', { id, name, is_super });
    return res.status(201).json({ ok: true, id });
  }

  // ── PATCH: toggle active / other updates ─────────────────
  if (req.method === 'PATCH') {
    const { id, active } = req.body ?? {};
    if (!id) return res.status(422).json(errBody('VALIDATION_ERROR', 'id is required.'));

    // Cannot deactivate yourself
    if (id === req.admin.id && active === false) {
      return res.status(400).json(errBody('CANNOT_SELF_DEACTIVATE', 'You cannot deactivate your own account.'));
    }

    const { error } = await db
      .from('admins')
      .update({ active: active ?? false })
      .eq('id', id);

    if (error) return res.status(500).json(errBody('DB_ERROR', error.message));

    await appendAudit(req.admin, active ? 'REACTIVATE_ADMIN' : 'DEACTIVATE_ADMIN', { target_id: id });
    return res.status(200).json({ ok: true });
  }

  return res.status(405).json(errBody('METHOD_NOT_ALLOWED', 'Method not allowed.'));
});
