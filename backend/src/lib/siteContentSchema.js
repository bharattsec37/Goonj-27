import { z } from 'zod';

function stripControlChars(input, allowNewlines = false) {
  let out = '';
  for (let i = 0; i < input.length; i += 1) {
    const code = input.charCodeAt(i);
    if (allowNewlines && code === 10) {
      out += '\n';
    } else if (code >= 32 && code !== 127) {
      out += input[i];
    } else if (!allowNewlines && (code === 9 || code === 10 || code === 13)) {
      out += ' ';
    }
  }
  return out.trim();
}

const cleanSingleLine = (max) =>
  z
    .string()
    .transform((s) => stripControlChars(s, false))
    .pipe(z.string().max(max));

const cleanMultiLine = (max) =>
  z
    .string()
    .transform((s) => stripControlChars(s.replace(/\r\n/g, '\n'), true))
    .pipe(z.string().max(max));

export function httpsOptionalUrl(max = 500) {
  return z
    .union([z.string(), z.null(), z.undefined()])
    .transform((val, ctx) => {
      const trimmed = String(val ?? '').trim();
      if (!trimmed) return '';
      if (trimmed.length > max) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `URL must be at most ${max} characters`,
        });
        return z.NEVER;
      }
      let parsed;
      try {
        parsed = new URL(trimmed);
      } catch {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Must be a valid https:// URL' });
        return z.NEVER;
      }
      if (parsed.protocol !== 'https:') {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Only https:// links are allowed' });
        return z.NEVER;
      }
      if (parsed.username || parsed.password) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'URLs must not contain embedded credentials',
        });
        return z.NEVER;
      }
      return parsed.toString();
    });
}

const optionalIsoDateTime = z
  .union([z.string(), z.null(), z.undefined()])
  .transform((val, ctx) => {
    const trimmed = String(val ?? '').trim();
    if (!trimmed) return '';
    const ts = Date.parse(trimmed);
    if (Number.isNaN(ts)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Invalid date/time format for announcement schedule',
      });
      return z.NEVER;
    }
    return trimmed;
  });

export const DEFAULT_SITE_CONTENT = Object.freeze({
  hero: {
    title: 'Goonj',
    subtitle: '',
    buttonLabel: 'Grab your pass',
  },
  event: {
    name: '',
    date: '',
    time: '',
    venue: '',
    address: '',
    mapUrl: '',
  },
  announcements: [],
  timeline: [],
  about: '',
  contact: {
    phone: '',
    email: '',
    instagramUrl: '',
  },
  footerText: '',
});

export const announcementItemSchema = z.object({
  text: cleanSingleLine(280).refine((s) => s.length >= 1, 'Announcement text is required'),
  pinned: z.boolean().optional().default(false),
  active: z.boolean().optional().default(true),
  startsAt: optionalIsoDateTime,
  endsAt: optionalIsoDateTime,
});

export const timelineItemSchema = z.object({
  time: cleanSingleLine(40).refine((s) => s.length >= 1, 'Schedule time is required'),
  title: cleanSingleLine(140).refine((s) => s.length >= 1, 'Schedule item title is required'),
  description: cleanSingleLine(300).optional().default(''),
});

export const siteContentSchema = z.object({
  hero: z
    .object({
      title: cleanSingleLine(120).optional().default('Goonj'),
      subtitle: cleanSingleLine(240).optional().default(''),
      buttonLabel: cleanSingleLine(60).optional().default('Grab your pass'),
    })
    .optional()
    .default(DEFAULT_SITE_CONTENT.hero),
  event: z
    .object({
      name: cleanSingleLine(200).optional().default(''),
      date: cleanSingleLine(40).optional().default(''),
      time: cleanSingleLine(80).optional().default(''),
      venue: cleanSingleLine(300).optional().default(''),
      address: cleanSingleLine(400).optional().default(''),
      mapUrl: httpsOptionalUrl(500).optional().default(''),
    })
    .optional()
    .default(DEFAULT_SITE_CONTENT.event),
  announcements: z
    .array(announcementItemSchema)
    .max(10, 'At most 10 announcements allowed')
    .optional()
    .default([]),
  timeline: z
    .array(timelineItemSchema)
    .max(20, 'At most 20 schedule items allowed')
    .optional()
    .default([]),
  about: cleanMultiLine(2000).optional().default(''),
  contact: z
    .object({
      phone: cleanSingleLine(40).optional().default(''),
      email: cleanSingleLine(120).optional().default(''),
      instagramUrl: httpsOptionalUrl(300).optional().default(''),
    })
    .optional()
    .default(DEFAULT_SITE_CONTENT.contact),
  footerText: cleanSingleLine(240).optional().default(''),
});

/** Merge any partial/missing DB JSON safely with DEFAULT_SITE_CONTENT so public rendering never crashes. */
export function normalizeSiteContent(raw) {
  const parsed = siteContentSchema.safeParse(raw ?? {});
  if (parsed.success) return parsed.data;
  return structuredClone(DEFAULT_SITE_CONTENT);
}

/** Return active announcements matching optional startsAt / endsAt windows, pinned items first. */
export function filterActiveAnnouncements(items, nowMs = Date.now()) {
  if (!Array.isArray(items)) return [];
  return items
    .filter((item) => {
      if (!item || item.active === false || !item.text) return false;
      if (item.startsAt) {
        const start = Date.parse(item.startsAt);
        if (!Number.isNaN(start) && nowMs < start) return false;
      }
      if (item.endsAt) {
        const end = Date.parse(item.endsAt);
        if (!Number.isNaN(end) && nowMs > end) return false;
      }
      return true;
    })
    .sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)));
}
