/**
 * api/_lib/schemas.js
 * Zod schemas for every endpoint.
 * Import the named schema you need in each handler.
 */
import { z } from 'zod';

// ── Shared primitives ────────────────────────────────────────

// Roll no: 3-12 alphanumeric chars (R1 — DO NOT hardcode a fixed length)
export const rollNoSchema = z
  .string()
  .min(1, 'Roll number is required')
  .transform(s => s.trim().replace(/\s+/g, '').toUpperCase())
  .pipe(
    z.string()
      .min(3,  'Roll number must be at least 3 characters')
      .max(12, 'Roll number must be at most 12 characters')
      .regex(/^[A-Z0-9]+$/, 'Roll number may only contain letters and digits')
  );

// Plain non-empty text field
const str = (label) =>
  z.string({ required_error: `${label} is required` })
   .trim()
   .min(1, `${label} is required`);

// Pagination
export const paginationSchema = z.object({
  page:  z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  q:     z.string().trim().optional(),
});

// ── Public endpoints ─────────────────────────────────────────

export const registerSchema = z.object({
  event_id:  z.coerce.number().int().positive(),
  name:      str('Name').max(120),
  branch:    str('Branch').max(100),
  roll_no:   rollNoSchema,
});

export const recoverSchema = z.object({
  roll_no:   rollNoSchema,
  name:      str('Name').max(120),
  event_id:  z.coerce.number().int().positive(),
});

export const statusSchema = z.object({
  token: z.string().trim().min(1, 'Token is required').max(64),
});

// ── Admin auth ───────────────────────────────────────────────

export const adminLoginSchema = z.object({
  id:       str('Admin ID').max(60),
  password: str('Password').max(200),
});

// ── Admin data management ────────────────────────────────────

export const rollMasterRowSchema = z.object({
  roll_no: rollNoSchema,
  name:    z.string().trim().max(120).optional().nullable(),
});

export const rollMasterBulkSchema = z.object({
  rows:     z.array(rollMasterRowSchema).min(1).max(2000),
  event_id: z.coerce.number().int().positive(),
});

export const galleryLinkSchema = z.object({
  title: str('Title').max(200),
  url: z
    .string()
    .url('Must be a valid URL')
    .refine(
      u => u.startsWith('https://drive.google.com') || u.startsWith('https://docs.google.com'),
      'Only https://drive.google.com or https://docs.google.com links are allowed'
    ),
});

export const scanTokenSchema = z.object({
  raw: z.string().trim().min(1),  // "GOONJ:<token>" or plain token
});

export const eventSettingsSchema = z.object({
  name:              str('Event name').max(200),
  event_date:        z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be YYYY-MM-DD'),
  venue:             str('Venue').max(300),
  pass_limit:        z.coerce.number().int().min(1),
  registration_open: z.boolean().optional().default(false),
});

export const passLimitSchema = z.object({
  event_id:   z.coerce.number().int().positive(),
  pass_limit: z.coerce.number().int().min(1),
});

export const changePasswordSchema = z.object({
  new_password: z.string().min(8, 'Password must be at least 8 characters').max(200),
});

export const addAdminSchema = z.object({
  id:       str('Admin ID').max(60).regex(/^[A-Za-z0-9_-]+$/, 'ID may only contain letters, digits, _ and -'),
  name:     str('Name').max(120),
  is_super: z.boolean().optional().default(false),
});

export const approveSchema = z.object({
  reg_id: z.string().uuid('Invalid registration ID'),
});

export const approveManySchema = z.object({
  reg_ids: z.array(z.string().uuid()).min(1).max(100),
});

export const resetPassSchema = z.object({
  roll_no:  rollNoSchema,
  event_id: z.coerce.number().int().positive(),
});

export const manualScanSchema = z.object({
  roll_no:  rollNoSchema,
  event_id: z.coerce.number().int().positive(),
});
