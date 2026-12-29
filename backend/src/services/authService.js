import { buildCookie, readCookie } from '../lib/cookies.js';
import { AppError, conflict, forbidden, notFound, unauthorized } from '../lib/errors.js';
import { hashPassword, isBcryptHash, verifyPassword } from '../lib/passwords.js';
import { SESSION_SECONDS, signSession, verifySession } from '../lib/tokens.js';

const MAX_LOGIN_FAILS = 5;
const TEN_MINUTES_MS = 10 * 60 * 1000;

const hashKeyForRole = (isSuper) => (isSuper ? 'super_password_hash' : 'admin_password_hash');
const versionKeyForRole = (isSuper) => (isSuper ? 'super_pwd_version' : 'admin_pwd_version');

export function createAuthService({ repositories, env }) {
  const { admins, settings, audit, loginAttempts } = repositories;
  const secureCookies = env.NODE_ENV === 'production' || Boolean(process.env.VERCEL);
  const lastSeenTouchByAdmin = new Map();
  const MARK_SEEN_THROTTLE_MS = 60_000;

  function parseVersion(raw) {
    const parsed = Number.parseInt(raw ?? '1', 10);
    return Number.isFinite(parsed) && parsed >= 1 ? parsed : 1;
  }

  async function currentVersion(isSuper) {
    const raw = await settings.get(versionKeyForRole(isSuper));
    return parseVersion(raw);
  }

  return {
    secureCookies,
    clearCookieHeader(secure = secureCookies) {
      return buildCookie(env.ADMIN_COOKIE_NAME, '', { maxAge: 0, secure });
    },

    async login({ id, password, ip, userAgent }) {
      if (await loginAttempts.isLocked(ip, id)) {
        throw new AppError(429, 'RATE_LIMITED', 'Too many failed attempts. Please wait 15 minutes.');
      }

      const admin = await admins.findById(id);
      const isActiveAccount = Boolean(admin && admin.active);

      if (!isActiveAccount) {
        await verifyPassword(password, null);
        await loginAttempts.recordFailure(ip, id);
        throw unauthorized('Invalid ID or password.');
      }

      const storedHash = await settings.get(hashKeyForRole(admin.is_super));
      if (!isBcryptHash(storedHash)) {
        throw new AppError(
          503,
          'PASSWORD_NOT_CONFIGURED',
          'Admin credentials have not been provisioned yet. Run the provisioning script.',
        );
      }

      const matches = await verifyPassword(password, storedHash);
      if (!matches) {
        const fails = await loginAttempts.recordFailure(ip, id);
        const remaining = Math.max(0, MAX_LOGIN_FAILS - fails);
        throw unauthorized(
          remaining > 0
            ? `Invalid ID or password. ${remaining} attempt${remaining === 1 ? '' : 's'} remaining.`
            : 'Too many failed attempts. Please wait 15 minutes.',
        );
      }

      await loginAttempts.clear(ip, id);
      await admins.recordLogin({ id: admin.id, ip, userAgent });
      await audit.append(admin, 'ADMIN_LOGIN', { ip });

      const pv = await currentVersion(admin.is_super);
      const role = admin.is_super ? 'super' : 'admin';
      const token = await signSession(env.JWT_SECRET, { id: admin.id, role, pv });
      const cookie = buildCookie(env.ADMIN_COOKIE_NAME, token, {
        maxAge: SESSION_SECONDS,
        secure: secureCookies,
      });

      return {
        cookie,
        admin: { id: admin.id, name: admin.name, is_super: admin.is_super },
      };
    },

    async logout(cookieHeader) {
      const token = readCookie(cookieHeader, env.ADMIN_COOKIE_NAME);
      if (token) {
        try {
          const payload = await verifySession(env.JWT_SECRET, token);
          const admin = await admins.findById(payload.id);
          if (admin) {
            await audit.append(admin, 'ADMIN_LOGOUT', {});
          }
        } catch {
          // Best-effort audit on logout when token is expired or invalid
        }
      }
      return this.clearCookieHeader();
    },

    async authenticate(cookieHeader) {
      const token = readCookie(cookieHeader, env.ADMIN_COOKIE_NAME);
      if (!token) throw unauthorized('Please log in.');

      let payload;
      try {
        payload = await verifySession(env.JWT_SECRET, token);
      } catch {
        throw unauthorized('Session expired. Please log in again.', { clearSession: true });
      }

      const claimedSuper = payload.role === 'super';
      const [admin, versionRaw] = await Promise.all([
        admins.findById(payload.id),
        settings.get(versionKeyForRole(claimedSuper)),
      ]);
      if (!admin || !admin.active) {
        throw unauthorized('Account inactive or not found.', { clearSession: true });
      }

      const expectedRole = admin.is_super ? 'super' : 'admin';
      const expectedVersion =
        admin.is_super === claimedSuper
          ? parseVersion(versionRaw)
          : await currentVersion(admin.is_super);
      if (payload.role !== expectedRole || payload.pv !== expectedVersion) {
        throw unauthorized('Session invalidated by a credential update. Please log in again.', {
          clearSession: true,
        });
      }

      const now = Date.now();
      const lastTouched = lastSeenTouchByAdmin.get(admin.id) ?? 0;
      if (now - lastTouched >= MARK_SEEN_THROTTLE_MS) {
        lastSeenTouchByAdmin.set(admin.id, now);
        admins.markSeen(admin.id).catch(() => {});
      }
      return admin;
    },

    async listAdmins() {
      const rows = await admins.list();
      const now = Date.now();
      return rows.map((row) => ({
        ...row,
        online_now: row.last_seen ? now - new Date(row.last_seen).getTime() < TEN_MINUTES_MS : false,
      }));
    },

    async addRegularAdmin(actor, { id, name }) {
      const existing = await admins.findById(id);
      if (existing) {
        throw conflict('DUPLICATE_ID', `Admin ID "${id}" already exists.`);
      }
      await admins.create({ id, name });
      await audit.append(actor, 'ADD_ADMIN', { id, name, is_super: false });
      return { id };
    },

    async setAdminActive(actor, { id, active }) {
      if (id === actor.id && !active) {
        throw new AppError(400, 'CANNOT_SELF_DEACTIVATE', 'You cannot deactivate your own account.');
      }
      const target = await admins.findById(id);
      if (!target) {
        throw notFound('NOT_FOUND', `Admin "${id}" not found.`);
      }
      if (target.is_super && !active) {
        const all = await admins.list();
        const activeSupers = all.filter((a) => a.is_super && a.active);
        if (activeSupers.length <= 1) {
          throw forbidden('Cannot deactivate the last active Super Admin.');
        }
      }
      await admins.setActive(id, active);
      await audit.append(actor, active ? 'REACTIVATE_ADMIN' : 'DEACTIVATE_ADMIN', { target_id: id });
    },

    async changeCommonPassword(actor, newPassword) {
      const superHash = await settings.get('super_password_hash');
      if (isBcryptHash(superHash) && (await verifyPassword(newPassword, superHash))) {
        throw new AppError(
          422,
          'PASSWORD_ROLE_COLLISION',
          'Common Admin password must be different from the Super Admin password.',
        );
      }
      const nextVersion = (await currentVersion(false)) + 1;
      await settings.set('admin_password_hash', await hashPassword(newPassword));
      await settings.set('admin_pwd_version', String(nextVersion));
      await audit.append(actor, 'CHANGE_ADMIN_PASSWORD', {});
    },

    async changeSuperPassword(actor, newPassword) {
      const commonHash = await settings.get('admin_password_hash');
      if (isBcryptHash(commonHash) && (await verifyPassword(newPassword, commonHash))) {
        throw new AppError(
          422,
          'PASSWORD_ROLE_COLLISION',
          'Super Admin password must be different from the common Admin password.',
        );
      }
      const nextVersion = (await currentVersion(true)) + 1;
      await settings.set('super_password_hash', await hashPassword(newPassword));
      await settings.set('super_pwd_version', String(nextVersion));
      await audit.append(actor, 'CHANGE_SUPER_PASSWORD', {});

      // Issue a fresh cookie for the acting Super Admin so they stay signed in
      const token = await signSession(env.JWT_SECRET, {
        id: actor.id,
        role: 'super',
        pv: nextVersion,
      });
      return buildCookie(env.ADMIN_COOKIE_NAME, token, {
        maxAge: SESSION_SECONDS,
        secure: secureCookies,
      });
    },
  };
}
