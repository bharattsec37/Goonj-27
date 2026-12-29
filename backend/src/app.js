import express from 'express';
import helmet from 'helmet';
import { loadEnv } from './config/env.js';
import { createLogger } from './lib/logger.js';
import { apiNotFound, errorHandler, requestContext } from './middleware/http.js';
import { createDb, createRepositories } from './repositories/index.js';
import { createApiRouter } from './routes/index.js';
import { createServices } from './services/index.js';

export function createApp({ env, repositories, logger: customLogger } = {}) {
  const resolvedEnv = env ?? loadEnv();
  const logger = customLogger ?? createLogger(resolvedEnv);
  const resolvedRepos = repositories ?? createRepositories(createDb(resolvedEnv), resolvedEnv);
  const services = createServices({ repositories: resolvedRepos, env: resolvedEnv });

  const app = express();
  app.disable('x-powered-by');

  app.use(
    helmet({
      contentSecurityPolicy: false, // Enforced at the Vercel edge on HTML responses
      crossOriginEmbedderPolicy: false,
    }),
  );
  app.use(
    requestContext(logger, {
      includeTimings: resolvedEnv.NODE_ENV !== 'production',
    }),
  );
  app.use(express.json({ limit: '512kb' }));

  app.use('/api', createApiRouter(services));
  app.use(apiNotFound);
  app.use(
    errorHandler({
      logger,
      secureCookies: services.auth.secureCookies,
      clearCookie: (secure) => services.auth.clearCookieHeader(secure),
    }),
  );

  return app;
}

let cachedApp = null;

/** Default handler for Vercel Serverless Function entry (api/index.js). */
export default function handler(req, res) {
  cachedApp ??= createApp();
  return cachedApp(req, res);
}
