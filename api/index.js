import { randomUUID } from 'node:crypto';
import { REQUIRED_APP_ENV_NAMES } from '../backend/src/config/env.js';

/**
 * Builds a Vercel serverless handler that safely catches boot/configuration errors
 * (including missing or whitespace-tainted env vars), logs ONLY variable names (never values),
 * and responds with JSON 503 SERVER_MISCONFIGURED + requestId instead of crashing with HTTP 500.
 */
export function createVercelHandler({
  loadAppModule = () => import('../backend/src/app.js'),
  envSource = () => process.env,
  logError = (line) => console.error(line),
} = {}) {
  let cachedApp = null;

  return async function vercelHandler(req, res) {
    if (!cachedApp) {
      try {
        const mod = await loadAppModule();
        cachedApp = mod.createApp({ env: undefined });
      } catch (bootErr) {
        const requestId =
          (typeof req?.headers?.['x-vercel-id'] === 'string' && req.headers['x-vercel-id']) ||
          randomUUID();

        const rawEnv = envSource() || {};
        const presentRequiredVars = REQUIRED_APP_ENV_NAMES.filter((k) => Boolean(rawEnv[k]));
        const missingRequiredVars = REQUIRED_APP_ENV_NAMES.filter((k) => !rawEnv[k]);
        const invalidVars = Array.isArray(bootErr?.invalidVars) ? bootErr.invalidVars : [];

        logError(
          JSON.stringify({
            level: 'error',
            msg: 'server_boot_failed',
            reqId: requestId,
            code: 'SERVER_MISCONFIGURED',
            errorName: bootErr?.name || 'Error',
            invalidEnvVars: invalidVars,
            missingRequiredVars,
            presentRequiredVars,
          }),
        );

        res.statusCode = 503;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('X-Request-Id', requestId);
        res.end(
          JSON.stringify({
            ok: false,
            code: 'SERVER_MISCONFIGURED',
            message: 'Server configuration error. Check deployment environment variables.',
            requestId,
          }),
        );
        return;
      }
    }

    return cachedApp(req, res);
  };
}

export default createVercelHandler();
