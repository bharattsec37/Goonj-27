import { DbError } from '../lib/errors.js';

export const PAGE_SIZE = 1000; // PostgREST returns at most 1000 rows per request

export function unwrap({ data, error }) {
  if (error) throw new DbError(error);
  return data;
}

export function unwrapPage({ data, count, error }) {
  if (error) throw new DbError(error);
  return { rows: data ?? [], total: count ?? 0 };
}

/** Read every row of an ordered query, 1000 at a time. buildQuery must order deterministically. */
export async function fetchAll(buildQuery) {
  const rows = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const batch = unwrap(await buildQuery().range(from, from + PAGE_SIZE - 1));
    rows.push(...batch);
    if (batch.length < PAGE_SIZE) return rows;
  }
}

export const rpc = async (db, name, params) => unwrap(await db.rpc(name, params));
