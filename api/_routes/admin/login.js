/**
 * POST /api/admin/login
 * Admin authentication (R7).
 * Rate-limit: 5 failures / 15 min per (IP + Admin ID).
 */
import { getDb, errBody } from '../../_lib/db.js';
import {
  checkPassword,
  setAdminCookie,
  isLoginLocked,
  recordLoginFail,
  clearLoginFails,
  getIp,
} from '../../_lib/auth.js';
import { appendAudit } from '../../_lib/audit.js';
import { adminLoginSchema } from '../../_lib/schemas.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json(errBody('METHOD_NOT_ALLOWED', 'Method not allowed.'));
  }

  const body = req.body ?? {};
  const parsed = adminLoginSchema.safeParse(body);
  if (!parsed.success) {
    return res.status(422).json(errBody('VALIDATION_ERROR', parsed.error.errors[0].message));
  }

  const { id, password } = parsed.data;
  const ip = getIp(req);

  // Rate limit check (R7)
  if (isLoginLocked(ip, id)) {
    return res.status(429).json(
      errBody('RATE_LIMITED', 'Too many failed attempts. Please wait 15 minutes.')
    );
  }

  const db = getDb();

  // Check admin exists and is active
  const { data: admin, error: adminErr } = await db
    .from('admins')
    .select('id, name, is_super, active')
    .eq('id', id)
    .single();

  if (adminErr || !admin || !admin.active) {
    recordLoginFail(ip, id);
    return res.status(401).json(errBody('INVALID_CREDENTIALS', 'Invalid ID or password.'));
  }

  // Fetch the shared password hash from settings
  const { data: setting, error: settingErr } = await db
    .from('settings')
    .select('value')
    .eq('key', 'admin_password_hash')
    .single();

  if (settingErr || !setting) {
    console.error('[login] admin_password_hash not found in settings');
    return res.status(500).json(errBody('SERVER_ERROR', 'Password not configured. Contact Super Admin.'));
  }

  // bcrypt compare
  const ok = await checkPassword(password, setting.value);
  if (!ok) {
    const fails = recordLoginFail(ip, id);
    const remaining = Math.max(0, 5 - fails);
    return res.status(401).json(
      errBody('INVALID_CREDENTIALS',
        remaining > 0
          ? `Invalid ID or password. ${remaining} attempt${remaining === 1 ? '' : 's'} remaining.`
          : 'Too many failed attempts. Please wait 15 minutes.'
      )
    );
  }

  // Success
  clearLoginFails(ip, id);

  const now = new Date().toISOString();

  // Update last_login + insert admin_logins (fire-and-forget)
  Promise.all([
    db.from('admins').update({ last_login: now, last_seen: now }).eq('id', admin.id),
    db.from('admin_logins').insert({
      admin_id:   admin.id,
      ip,
      user_agent: req.headers['user-agent'] ?? '',
    }),
  ]).catch(e => console.error('[login] post-login update:', e.message));

  await appendAudit(admin, 'ADMIN_LOGIN', { ip });
  await setAdminCookie(res, { id: admin.id, name: admin.name, is_super: admin.is_super }, req);

  return res.status(200).json({
    ok:       true,
    id:       admin.id,
    name:     admin.name,
    is_super: admin.is_super,
  });
}
