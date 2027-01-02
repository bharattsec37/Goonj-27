const DATE_ONLY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

const istDateFormatter = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: 'Asia/Kolkata',
});

const istDateTimeFormatter = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: true,
  timeZone: 'Asia/Kolkata',
});

/**
 * Formats a YYYY-MM-DD date-only string or ISO timestamp as "8 January 2027"
 * in en-IN / Asia/Kolkata with ZERO day shift regardless of host OS timezone.
 * Non-ISO free-text display strings are returned unchanged.
 */
export function formatDisplayDate(value) {
  if (!value) return '';
  const str = String(value).trim();
  if (!str) return '';

  const m = DATE_ONLY_RE.exec(str);
  if (m) {
    const year = Number(m[1]);
    const month = Number(m[2]);
    const day = Number(m[3]);
    // Anchor at 12:00 UTC (= 17:30 Asia/Kolkata on the same calendar date) so no timezone shifts the day
    const utcNoon = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
    if (
      utcNoon.getUTCFullYear() !== year ||
      utcNoon.getUTCMonth() !== month - 1 ||
      utcNoon.getUTCDate() !== day
    ) {
      return str;
    }
    return istDateFormatter.format(utcNoon);
  }

  // Full ISO timestamp
  if (/^\d{4}-\d{2}-\d{2}T/.test(str)) {
    const dt = new Date(str);
    if (!Number.isNaN(dt.getTime())) {
      return istDateFormatter.format(dt);
    }
  }

  return str;
}

export function formatIstDateTime(value) {
  if (!value) return '';
  const dt = new Date(value);
  if (Number.isNaN(dt.getTime())) return String(value);
  return istDateTimeFormatter.format(dt);
}
