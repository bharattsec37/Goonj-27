import { z } from 'zod';
import { optionalDriveUrlSchema } from './driveUrl.js';
import { siteContentSchema } from './siteContentSchema.js';

const text = (label, max) =>
  z.string({ required_error: `${label} is required` }).trim().min(1, `${label} is required`).max(max);

const id = z.coerce.number().int().positive();

/** Roll no: trimmed, inner spaces removed, upper-cased, 3-12 letters/digits (R1). */
export const rollNo = z
  .string({ required_error: 'Roll number is required' })
  .transform((s) => s.trim().replace(/\s+/g, '').toUpperCase())
  .pipe(
    z
      .string()
      .min(3, 'Roll number must be at least 3 characters')
      .max(12, 'Roll number must be at most 12 characters')
      .regex(/^[A-Z0-9]+$/, 'Roll number may only contain letters and digits'),
  );

const password = z.string().min(8, 'Password must be at least 8 characters').max(200);

// ── Public ──────────────────────────────────────────────────
export const registerBody = z.object({
  event_id: id,
  name: text('Name', 120),
  branch: text('Branch', 100),
  roll_no: rollNo,
});
export const recoverBody = z.object({ roll_no: rollNo, name: text('Name', 120), event_id: id });
export const statusBody = z.object({ token: text('Token', 64) });

// ── Admin session ───────────────────────────────────────────
export const loginBody = z.object({ id: text('Admin ID', 60), password: text('Password', 200) });

// ── Shared query shapes ─────────────────────────────────────
export const pageQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  q: z.string().trim().max(100).optional(),
  event_id: id.optional(),
});
export const studentsQuery = pageQuery.extend({
  type: z.enum(['registered', 'attended']).default('registered'),
});
export const rollMasterQuery = pageQuery.extend({
  branch_id: id.optional(),
});
export const exportQuery = z.object({
  type: z.enum(['registered', 'attended']).default('registered'),
  format: z.enum(['docx', 'csv']).default('csv'),
  event_id: id.optional(),
});
export const eventIdQuery = z.object({ event_id: id.optional() });

// ── Admins ──────────────────────────────────────────────────
export const addAdminBody = z
  .object({
    id: text('Admin ID', 60).regex(/^[A-Za-z0-9_-]+$/, 'ID may only contain letters, digits, _ and -'),
    name: text('Name', 120),
  })
  .strict();
export const adminsPostBody = z.union([
  z.object({ new_password: password }).strict(),
  z.object({ new_super_password: password }).strict(),
  addAdminBody,
]);
export const setActiveBody = z.object({ id: text('Admin ID', 60), active: z.boolean() });

// ── Queue (limit / waiting / reset) ─────────────────────────
export const approveBody = z.union([
  z.object({ reg_id: z.string().uuid('Invalid registration ID') }),
  z.object({ reg_ids: z.array(z.string().uuid()).min(1).max(100) }),
]);
export const passLimitBody = z.object({ event_id: id, pass_limit: z.coerce.number().int().min(1) });
export const resetPassBody = z.object({ roll_no: rollNo, event_id: id });

// ── Roll master (Bug 3: branch_id required; bulk uses branch import wizard) ──
export const rollMasterPostBody = z.object({
  roll_no: rollNo,
  name: z.string().trim().max(120).optional().nullable(),
  branch_id: id,
  year: z.string().trim().max(20).optional().nullable(),
  section: z.string().trim().max(20).optional().nullable(),
  event_id: id.optional(),
});
export const rollMasterDeleteBody = z.union([
  z.object({ all: z.literal(true), event_id: id.optional(), confirm: z.literal('DELETE ALL') }),
  z.object({ roll_no: rollNo, branch_id: id.optional(), event_id: id.optional() }),
]);

// ── Gallery & Event Photo Drive (A4 / F5 / F6) ──────────────
const sort = z.coerce.number().int().default(0);
export const galleryPostBody = z.object({
  kind: z.literal('photo').optional().default('photo'),
  title: text('Title', 200),
  sort,
  thumb_name: z.string().min(1).max(200),
  full_name: z.string().min(1).max(200),
});
export const galleryPatchBody = z.object({
  id,
  show_on_homepage: z.boolean(),
});
export const galleryDeleteBody = z.object({ id });

export const drivePutBody = z.object({
  upload_drive_url: optionalDriveUrlSchema,
  main_drive_url: optionalDriveUrlSchema,
});

// ── Event and branches ──────────────────────────────────────
const eventDetails = {
  name: text('Event name', 200).optional(),
  event_date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be YYYY-MM-DD')
    .optional(),
  venue: text('Venue', 300).optional(),
};
export const eventPatchBody = z
  .object({ event_id: id, registration_open: z.boolean().optional(), ...eventDetails })
  .refine(
    (b) => ['registration_open', 'name', 'event_date', 'venue'].some((k) => b[k] !== undefined),
    'Nothing to update',
  );
export const newEventBody = z.object({
  name: text('Event name', 200),
  event_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be YYYY-MM-DD'),
  venue: text('Venue', 300),
  pass_limit: z.coerce.number().int().min(1),
});
export const branchPostBody = z.object({ name: text('Branch name', 100) });
export const branchPatchBody = z.union([
  z.object({ order: z.array(id).min(1).max(100) }),
  z
    .object({ id, name: text('Branch name', 100).optional(), active: z.boolean().optional() })
    .refine((b) => b.name !== undefined || b.active !== undefined, 'Nothing to update'),
]);

// ── Branch-wise student data (F1 / R11 / R12) ───────────────
export const branchIdParam = z.object({ branchId: id });

const extraCellValue = z.union([z.string().max(300), z.number(), z.boolean(), z.null()]);

export const branchImportRow = z.object({
  roll_no: z.string({ required_error: 'Roll number is required' }).max(60),
  name: z.string().max(200).optional().nullable(),
  year: z.string().trim().max(20).optional().nullable(),
  section: z.string().trim().max(20).optional().nullable(),
  extra: z.record(z.string().max(80), extraCellValue).optional().default({}),
});

export const branchConflictPreviewBody = z.object({
  event_id: id.optional(),
  rolls: z.array(z.string().max(40)).max(5000).default([]),
});

export const branchImportBody = z
  .object({
    event_id: id.optional(),
    mode: z.enum(['merge', 'replace']).default('merge'),
    import_id: z
      .string()
      .trim()
      .min(8)
      .max(80)
      .regex(/^[A-Za-z0-9_-]+$/)
      .optional(),
    force_move: z.boolean().optional().default(false),
    rows: z.array(branchImportRow).max(500, 'Each import batch may contain at most 500 rows'),
  })
  .refine(
    (b) => b.mode === 'replace' || Boolean(b.import_id) || b.rows.length >= 1,
    'At least one row is required',
  );

export const branchFinalizeBody = z.object({
  event_id: id.optional(),
  import_id: z
    .string()
    .trim()
    .min(8)
    .max(80)
    .regex(/^[A-Za-z0-9_-]+$/),
});

export const branchStudentsDeleteBody = z.union([
  z.object({
    all: z.literal(true),
    event_id: id.optional(),
    confirm: z.literal('DELETE BRANCH DATA'),
  }),
  z.object({
    roll_no: rollNo,
    event_id: id.optional(),
  }),
]);

// ── Photo Booth Frames (F4 / A10 / R14) ─────────────────────
export const frameIdParam = z.object({ id });
export const frameAssetQuery = z.object({
  kind: z.enum(['full', 'thumb']).default('full'),
  v: z.coerce.number().int().optional(),
});
export const framePostBody = z.object({
  name: text('Frame name', 120),
  mime_type: z.enum(['image/webp', 'image/png']).default('image/webp'),
});
export const frameReplaceBody = z.object({
  name: text('Frame name', 120).optional(),
  mime_type: z.enum(['image/webp', 'image/png']).default('image/webp'),
});
export const framePatchBody = z.union([
  z.object({ order: z.array(id).min(1).max(12) }),
  z
    .object({
      id,
      name: text('Frame name', 120).optional(),
      active: z.boolean().optional(),
    })
    .refine((b) => b.name !== undefined || b.active !== undefined, 'Nothing to update'),
]);
export const frameDeleteBody = z.object({
  id,
  confirm: z.literal('DELETE FRAME'),
});

// ── Homepage Content Management (F6 / A12 / R16) ────────────
export const siteContentPutBody = siteContentSchema;
export const siteRevertBody = z.object({
  version: z.coerce.number().int().positive(),
});
export const siteResetBody = z.object({
  confirm: z.literal('RESET HOMEPAGE'),
});

// ── Scanner ─────────────────────────────────────────────────
export const scanBody = z.discriminatedUnion('action', [
  z.object({ action: z.literal('lookup'), raw: text('QR text', 200) }),
  z.object({ action: z.literal('attend'), token: text('Token', 64) }),
  z.object({ action: z.literal('lookup_roll'), roll_no: rollNo, event_id: id }),
]);
