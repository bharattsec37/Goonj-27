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

/** A database error. Logged with reqId, never shown raw to the client. */
export class DbError extends Error {
  constructor(error) {
    super(error?.message || 'Database query failed');
    this.name = 'DbError';
    this.code = error?.code;
    this.details = error?.details;
    this.hint = error?.hint;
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
  DATABASE_SCHEMA_OUTDATED: 503,
};

const SCHEMA_ERROR_CODES = new Set([
  '42P01',
  '42703',
  '42883',
  'PGRST202',
  'PGRST204',
  'PGRST205',
]);

const MIGRATION_HINTS = [
  {
    pattern: /schema_status|finalize_branch_import|get_admin_dashboard|preview_branch_conflicts|import_id/i,
    id: '009',
    file: 'backend/db/migrations/009_schema_status_and_import_sessions.sql',
  },
  {
    pattern: /site_content|publish_site_content/i,
    id: '008',
    file: 'backend/db/migrations/008_site_content.sql',
  },
  {
    pattern: /upload_drive_url|main_drive_url|show_on_homepage|deprecated/i,
    id: '007',
    file: 'backend/db/migrations/007_event_photo_drive.sql',
  },
  {
    pattern: /photo_frames/i,
    id: '006',
    file: 'backend/db/migrations/006_photo_frames.sql',
  },
  {
    pattern: /import_branch_rolls|clear_branch_rolls|get_branch_stats|branch_id|section|extra/i,
    id: '005',
    file: 'backend/db/migrations/005_branch_student_data.sql',
  },
];

/**
 * Translates missing Postgres/PostgREST schema object errors into a safe 503 AppError
 * telling the admin which numbered migration file needs to be applied.
 */
export function translateMissingSchemaError(err) {
  if (!err) return null;
  const msg = `${err.message ?? ''} ${err.details ?? ''} ${err.hint ?? ''}`;
  const isMissingObj =
    SCHEMA_ERROR_CODES.has(err.code) ||
    /could not find the (function|table|column)|does not exist/i.test(msg);
  if (!isMissingObj) return null;

  for (const item of MIGRATION_HINTS) {
    if (item.pattern.test(msg)) {
      return new AppError(
        503,
        'DATABASE_SCHEMA_OUTDATED',
        `Database is behind: run migration ${item.id} (${item.file}).`,
        { missing_migration: item.id },
      );
    }
  }

  return new AppError(
    503,
    'DATABASE_SCHEMA_OUTDATED',
    'Database is behind: run `npm run db:check` to see which migration is missing.',
  );
}

/** Turn a failed database-function result ({ ok:false, code, message, ... }) into an AppError. */
export function fromRpcFailure(result) {
  const { code, message, ...extra } = result;
  delete extra.ok;
  return new AppError(STATUS_BY_CODE[code] ?? 400, code, message, extra);
}
