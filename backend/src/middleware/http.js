import { randomUUID } from 'node:crypto';
import { AppError, notFound } from '../lib/errors.js';

/** Request id + one access-log line. Never logs cookies, bodies or query strings. */
export function requestContext(logger) {
  return (req, res, next) => {
    req.id = req.get('x-vercel-id') ?? randomUUID();
    res.setHeader('X-Request-Id', req.id);
    const started = process.hrtime.bigint();
    res.on('finish', () => {
      logger.info(
        {
          reqId: req.id,
          method: req.method,
          path: req.path,
          status: res.statusCode,
          ms: Number((process.hrtime.bigint() - started) / 1_000_000n),
        },
        'request',
      );
    });
    next();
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
    if (err instanceof AppError) {
      if (err.clearSession) res.setHeader('Set-Cookie', clearCookie(secureCookies));
      return res
        .status(err.status)
        .json({ ok: false, code: err.code, message: err.message, ...err.extra });
    }
    if (err.type === 'entity.parse.failed') {
      return res
        .status(400)
        .json({ ok: false, code: 'INVALID_JSON', message: 'Invalid JSON request body.' });
    }
    if (err.type === 'entity.too.large') {
      return res
        .status(413)
        .json({ ok: false, code: 'PAYLOAD_TOO_LARGE', message: 'Request is too large.' });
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
