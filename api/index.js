/**
 * api/index.js
 * Unified Vercel Serverless Function router for all /api/* endpoints.
 *
 * Keeping all handlers inside api/_routes/ (underscore-prefixed directories are
 * bundled into this function rather than deployed as separate functions) keeps
 * the entire project at 2 Serverless Functions total (api/index.js + api/health.js),
 * well below Vercel Hobby's 12-function deployment limit.
 */
import healthHandler      from './_routes/health.js';
import configHandler      from './_routes/public/config.js';
import registerHandler    from './_routes/register.js';
import recoverHandler     from './_routes/recover.js';
import statusHandler      from './_routes/status.js';
import galleryHandler     from './_routes/gallery.js';

import adminLoginHandler      from './_routes/admin/login.js';
import adminLogoutHandler     from './_routes/admin/logout.js';
import adminMeHandler         from './_routes/admin/me.js';
import adminDashboardHandler  from './_routes/admin/dashboard.js';
import adminAdminsHandler     from './_routes/admin/admins.js';
import adminStudentsHandler   from './_routes/admin/students.js';
import adminExportHandler     from './_routes/admin/export.js';
import adminQrHandler         from './_routes/admin/qr.js';
import adminRollMasterHandler from './_routes/admin/roll-master.js';
import adminGalleryHandler    from './_routes/admin/gallery.js';
import adminLogsHandler       from './_routes/admin/logs.js';
import adminEventHandler      from './_routes/admin/event.js';
import adminBackupHandler     from './_routes/admin/backup.js';
import adminScanHandler       from './_routes/admin/scan.js';
import { handleLocalUpload }  from './_lib/local-db.js';

const ROUTES = {
  'health':            healthHandler,
  'public/config':     configHandler,
  'register':          registerHandler,
  'recover':           recoverHandler,
  'status':            statusHandler,
  'gallery':           galleryHandler,
  'admin/login':       adminLoginHandler,
  'admin/logout':      adminLogoutHandler,
  'admin/me':          adminMeHandler,
  'admin/dashboard':   adminDashboardHandler,
  'admin/admins':      adminAdminsHandler,
  'admin/students':    adminStudentsHandler,
  'admin/export':      adminExportHandler,
  'admin/qr':          adminQrHandler,
  'admin/roll-master': adminRollMasterHandler,
  'admin/gallery':     adminGalleryHandler,
  'admin/logs':        adminLogsHandler,
  'admin/event':       adminEventHandler,
  'admin/backup':      adminBackupHandler,
  'admin/scan':        adminScanHandler,
  '__local_upload':    handleLocalUpload,
};

function extractRoute(req) {
  const parsed = new URL(req.url || '/', 'http://localhost');

  if (!req.query || typeof req.query !== 'object') {
    req.query = Object.fromEntries(parsed.searchParams.entries());
  } else {
    for (const [k, v] of parsed.searchParams.entries()) {
      if (req.query[k] === undefined) req.query[k] = v;
    }
  }

  if (req.query.__route !== undefined) {
    const raw = Array.isArray(req.query.__route)
      ? req.query.__route.join('/')
      : String(req.query.__route);
    delete req.query.__route;
    const cleaned = raw.replace(/^\/+|\/+$/g, '');
    if (cleaned && cleaned !== 'index.js') return cleaned;
  }

  const routeParam = parsed.searchParams.get('__route');
  if (routeParam) {
    delete req.query.__route;
    return routeParam.replace(/^\/+|\/+$/g, '');
  }

  return parsed.pathname
    .replace(/^\/api\/?/, '')
    .replace(/\/+$/, '');
}

export default async function handler(req, res) {
  const route = extractRoute(req);

  if (typeof req.body === 'string' && req.body.trim()) {
    try {
      req.body = JSON.parse(req.body);
    } catch {
      return res.status(400).json({
        ok: false,
        code: 'INVALID_JSON',
        message: 'Invalid JSON request body.',
      });
    }
  }

  const routeHandler = ROUTES[route];
  if (!routeHandler) {
    return res.status(404).json({
      ok: false,
      code: 'NOT_FOUND',
      message: `API endpoint /api/${route} not found.`,
    });
  }

  try {
    return await routeHandler(req, res);
  } catch (err) {
    console.error(`[api/${route}]`, err?.message || err);
    if (!res.headersSent) {
      const isConfigErr = /Missing SUPABASE_|JWT_SECRET/i.test(err?.message || '');
      return res.status(isConfigErr ? 503 : 500).json({
        ok: false,
        code: isConfigErr ? 'SERVER_CONFIG_ERROR' : 'SERVER_ERROR',
        message: isConfigErr
          ? `Server configuration incomplete: ${err.message}`
          : 'Something went wrong. Please try again.',
      });
    }
  }
}
