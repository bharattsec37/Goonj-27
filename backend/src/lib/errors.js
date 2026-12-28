/** An error that is safe to show to the client. */
export class AppError extends Error {
  constructor(status, code, message, extra = {}) {
    super(message);
    this.name = 'AppError';
    this.status = status;
    this.code = code;
    this.extra = extra;
    this.clearSession = false;
  }
}

/** A database error. Logged, never shown to the client. */
export class DbError extends Error {
  constructor(error) {
    super(error.message);
    this.name = 'DbError';
    this.code = error.code;
  }
}

export const unauthorized = (message = 'Please log in.', { clearSession = false } = {}) => {
  const err = new AppError(401, 'UNAUTHORIZED', message);
  err.clearSession = clearSession;
  return err;
};
export const forbidden = (message = 'Super Admin access required.') =>
  new AppError(403, 'FORBIDDEN', message);
export const notFound = (code, message) => new AppError(404, code, message);
export const conflict = (code, message) => new AppError(409, code, message);
export const invalid = (message) => new AppError(422, 'VALIDATION_ERROR', message);

const STATUS_BY_CODE = {
  ALREADY_REGISTERED: 409,
  ALREADY_ENTERED: 409,
  ALREADY_CONFIRMED: 409,
  MAX_FRAMES_REACHED: 409,
  ROLL_NOT_FOUND: 404,
  NOT_REGISTERED: 404,
  INVALID_QR: 404,
  NOT_FOUND: 404,
  REGISTRATION_CLOSED: 403,
  NO_MASTER_NAME: 403,
  NOT_CONFIRMED: 403,
  RECOVER_LOCKED: 429,
  INVALID_BRANCH: 422,
  ROLL_BRANCH_MISMATCH: 422,
  VALIDATION_ERROR: 422,
};

/** Turn a failed database-function result ({ ok:false, code, message, ... }) into an AppError. */
export function fromRpcFailure(result) {
  const { code, message, ...extra } = result;
  delete extra.ok;
  return new AppError(STATUS_BY_CODE[code] ?? 400, code, message, extra);
}
