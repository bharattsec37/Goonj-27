import { randomUUID } from 'node:crypto';
import { AppError, notFound, translateMissingSchemaError } from '../lib/errors.js';
import { runWithRequestMetrics } from '../lib/requestMetrics.js';

/**
 * Request id + one access-log line + dev Server-Timing header & DB round-trip counter.
 * Never logs cookies, bodies, or query strings.
 */
export function requestContext(logger, { includeTimings = false } = {}) {
  return (req, res, next) => {
    req.id = req.get('x-vercel-id') ?? randomUUID();
    res.setHeader('X-Request-Id', req.id);
    const started = process.hrtime.bigint();

    runWithRequestMetrics((metrics) => {
      if (includeTimings) {
        const origWriteHead = res.writeHead.bind(res);
        res.writeHead = function patchedWriteHead(...args) {
          if (!res.headersSent) {
            const totalMs = Number(process.hrtime.bigint() - started) / 1_000_000;
            const dbMs = Math.round(metrics.dbMs * 10) / 10;
            res.setHeader(
              'Server-Timing',
              `total;dur=${totalMs.toFixed(1)}, db;dur=${dbMs.toFixed(1)};desc="calls=${metrics.dbCalls}"`,
            );
          }
          return origWriteHead(...args);
        };
      }

      res.on('finish', () => {
        const totalMs = Math.round((Number(process.hrtime.bigint() - started) / 1_000_000) * 10) / 10;
        const logFields = {
          reqId: req.id,
          method: req.method,
          path: req.path,
          status: res.statusCode,
          ms: totalMs,
          ...(includeTimings
            ? { dbCalls: metrics.dbCalls, dbMs: Math.round(metrics.dbMs * 10) / 10 }
            : {}),
        };
        logger.info(logFields, 'request');
      });

      next();
    });
  };
}

export const noStore = (req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  next();
};

export const apiNotFound = (req, res, next) =>
  next(notFound('NOT_FOUND', `API endpoint ${req.path} not found.`));

export function errorHandler({ logger, secureCookies, clearCookie }) {
  // Express identifies error handlers by their 4 parameters.
  // eslint-disable-next-line no-unused-vars
  return (err, req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    const schemaErr = !(err instanceof AppError) ? translateMissingSchemaError(err) : null;
    const effective = schemaErr ?? err;

    if (effective instanceof AppError) {
      if (effective.status >= 500) {
        logger.error({ reqId: req.id, code: effective.code, err }, 'handled 5xx error');
      }
      if (effective.clearSession) res.setHeader('Set-Cookie', clearCookie(secureCookies));
      return res.status(effective.status).json({
        ok: false,
        code: effective.code,
        message: effective.message,
        requestId: req.id,
        ...effective.extra,
      });
    }

    if (err.type === 'entity.parse.failed') {
      return res.status(400).json({
        ok: false,
        code: 'INVALID_JSON',
        message: 'Invalid JSON request body.',
        requestId: req.id,
      });
    }

    if (err.type === 'entity.too.large') {
      return res.status(413).json({
        ok: false,
        code: 'PAYLOAD_TOO_LARGE',
        message: 'Request is too large.',
        requestId: req.id,
      });
    }

    logger.error({ reqId: req.id, err }, 'unhandled error');
    return res.status(500).json({
      ok: false,
      code: 'SERVER_ERROR',
      message: 'Something went wrong. Please try again.',
      requestId: req.id,
    });
  };
}
