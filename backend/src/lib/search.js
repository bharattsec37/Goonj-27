/**
 * Search text goes into a PostgREST filter string, where , ( ) " % _ \ have meaning.
 * Keep letters, digits, space . ' - only.
 */
export function cleanSearch(text) {
  return String(text ?? '')
    .replace(/[^\p{L}\p{N} .'-]/gu, '')
    .trim()
    .slice(0, 60);
}

/** PostgREST `or` filter matching any of the given columns. Returns null for empty search. */
export function searchFilter(text, columns) {
  const q = cleanSearch(text);
  return q ? columns.map((c) => `${c}.ilike.%${q}%`).join(',') : null;
}
