import { z } from 'zod';

export const ALLOWED_DRIVE_HOSTS = Object.freeze(['drive.google.com', 'docs.google.com']);

/**
 * Validates an optional Google Drive / Google Docs HTTPS URL against the strict host allow-list.
 * Prevents prefix bypasses such as `https://drive.google.com.attacker.tld/...`.
 */
export function parseAllowedDriveUrl(raw) {
  if (raw === null || raw === undefined) return { ok: true, value: null };
  const trimmed = String(raw).trim();
  if (trimmed === '') return { ok: true, value: null };
  if (trimmed.length > 500) {
    return { ok: false, error: 'Drive URL must be at most 500 characters.' };
  }

  let url;
  try {
    url = new URL(trimmed);
  } catch {
    return { ok: false, error: 'Must be a valid https:// URL.' };
  }

  if (url.protocol !== 'https:') {
    return { ok: false, error: 'Only https:// links are allowed.' };
  }
  if (url.username || url.password) {
    return { ok: false, error: 'URLs must not contain embedded credentials.' };
  }
  if (!ALLOWED_DRIVE_HOSTS.includes(url.hostname.toLowerCase())) {
    return {
      ok: false,
      error: `Host "${url.hostname}" is not allowed. Use https://drive.google.com or https://docs.google.com.`,
    };
  }

  return { ok: true, value: url.toString() };
}

export const optionalDriveUrlSchema = z
  .union([z.string(), z.null(), z.undefined()])
  .transform((val, ctx) => {
    const parsed = parseAllowedDriveUrl(val);
    if (!parsed.ok) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: parsed.error });
      return z.NEVER;
    }
    return parsed.value;
  });
