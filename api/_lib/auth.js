/**
 * api/_lib/auth.js
 * JWT cookie management, bcrypt helpers, rate limiting, middleware.
 */
import { SignJWT, jwtVerify } from 'jose';
import bcrypt from 'bcryptjs';
import { getDb, errBody } from './db.js';

// ── Cookie config ────────────────────────────────────────────

const COOKIE_MAX_AGE = 60 * 60 * 12; // 12 hours in seconds
const LOCAL_DEV_JWT_FALLBACK = 'goonj-local-dev-only-jwt-secret-do-not-use-in-prod-0123456789abcdef';

function cookieName() {
  return process.env.ADMIN_COOKIE_NAME || 'goonj_admin';
}

function jwtSecret() {
  const s = process.env.JWT_SECRET || (!process.env.VERCEL ? LOCAL_DEV_JWT_FALLBACK : '');
  if (!s) throw new Error('JWT_SECRET env var is not set');
  return new TextEncoder().encode(s);
}

function shouldUseSecureCookie(req) {
  if (process.env.VERCEL) return true;
  if (req?.headers?.['x-forwarded-proto'] === 'https') return true;
  if (req?.socket?.encrypted) return true;
  return false;
}

/** Set the admin session cookie on the response. */
export async function setAdminCookie(res, payload, req) {
  const token = await new SignJWT(payload)
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime('12h')
    .sign(jwtSecret());

  const parts = [
    `${cookieName()}=${token}`,
    `Max-Age=${COOKIE_MAX_AGE}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Strict',
  ];
  if (shouldUseSecureCookie(req)) parts.push('Secure');

  res.setHeader('Set-Cookie', parts.join('; '));
}

/** Clear the admin session cookie. */
export function clearAdminCookie(res, req) {
  const parts = [
    `${cookieName()}=`,
    'Max-Age=0',
    'Path=/',
    'HttpOnly',
    'SameSite=Strict',
  ];
  if (shouldUseSecureCookie(req)) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}

/** Parse and verify the JWT cookie from the request. Returns payload or null. */
export async function verifyAdminCookie(req) {
  try {
    const raw = req.headers.cookie || '';
    const name = cookieName();
    const match = raw.split(';').map(s => s.trim()).find(s => s.startsWith(name + '='));
    if (!match) return null;
    const token = match.slice(name.length + 1);
    const { payload } = await jwtVerify(token, jwtSecret());
    return payload;
  } catch {
    return null;
  }
}

// ── bcrypt helpers ───────────────────────────────────────────

/** Hash a plain-text password. Use saltRounds=12 for production. */
export async function hashPassword(plain) {
  return bcrypt.hash(plain, 12);
}

/** Compare plain password against a stored bcrypt hash. */
export async function checkPassword(plain, hash) {
  return bcrypt.compare(plain, hash);
}

// ── In-memory login rate limiter (R7) ───────────────────────
const _loginAttempts = new Map();

const RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000; // 15 min
const RATE_LIMIT_MAX       = 5;

function rateLimitKey(ip, adminId) {
  return `${ip}:${adminId}`;
}

/** Returns true if this (ip, adminId) pair is currently locked out. */
export function isLoginLocked(ip, adminId) {
  const key = rateLimitKey(ip, adminId);
  const entry = _loginAttempts.get(key);
  if (!entry) return false;
  if (Date.now() - entry.windowStart > RATE_LIMIT_WINDOW_MS) {
    _loginAttempts.delete(key);
    return false;
  }
  return entry.fails >= RATE_LIMIT_MAX;
}

/** Record a failed login attempt. Returns current fail count. */
export function recordLoginFail(ip, adminId) {
  const key = rateLimitKey(ip, adminId);
  const now = Date.now();
  let entry = _loginAttempts.get(key);
  if (!entry || now - entry.windowStart > RATE_LIMIT_WINDOW_MS) {
    entry = { fails: 0, windowStart: now };
  }
  entry.fails += 1;
  _loginAttempts.set(key, entry);
  return entry.fails;
}

/** Clear fail count on successful login. */
export function clearLoginFails(ip, adminId) {
  _loginAttempts.delete(rateLimitKey(ip, adminId));
}

/** Get the caller's IP from the Vercel request. */
export function getIp(req) {
  return (
    req.headers['x-forwarded-for']?.split(',')[0]?.trim() ||
    req.socket?.remoteAddress ||
    'unknown'
  );
}

// ── Middleware: requireAdmin ─────────────────────────────────

/**
 * Wraps a Vercel handler with admin-auth enforcement.
 * Verifies JWT cookie, checks admin is still active in DB.
 * Attaches req.admin = { id, name, is_super } on success.
 */
export function requireAdmin(handler) {
  return async (req, res) => {
    const payload = await verifyAdminCookie(req);
    if (!payload) {
      return res.status(401).json(errBody('UNAUTHORIZED', 'Please log in.'));
    }

    // Re-check active flag on every request
    const db = getDb();
    const { data: admin, error } = await db
      .from('admins')
      .select('id, name, is_super, active')
      .eq('id', payload.id)
      .single();

    if (error || !admin || !admin.active) {
      clearAdminCookie(res, req);
      return res.status(401).json(errBody('UNAUTHORIZED', 'Account inactive or not found.'));
    }

    // Refresh last_seen (fire-and-forget, non-blocking)
    Promise.resolve(
      db.from('admins').update({ last_seen: new Date().toISOString() }).eq('id', admin.id)
    ).catch(() => {});

    req.admin = admin;
    return handler(req, res);
  };
}

/**
 * Wraps a handler and additionally requires is_super=true (R10).
 */
export function requireSuper(handler) {
  return requireAdmin(async (req, res) => {
    if (!req.admin.is_super) {
      return res.status(403).json(errBody('FORBIDDEN', 'Super Admin access required.'));
    }
    return handler(req, res);
  });
}
