import { supabase } from './supabase'
import { throwIfError, type OnlineError } from './onlineErrors'

export { throwIfError, isMissingFunctionError, type OnlineError } from './onlineErrors'

/**
 * Online-first data helpers.
 *
 * Kairo no longer keeps a local database or an offline queue: every read
 * and write goes straight to Supabase (RLS scopes rows to the signed-in
 * user) and failures throw so the UI can surface them. Nothing is queued
 * for later — if there is no connection, the operation fails visibly.
 *
 * The generated Database types predate several columns (updated_at /
 * deleted_at on most tables, recurring_tasks entirely), so table access
 * goes through one narrow untyped boundary here instead of scattering
 * casts across hooks.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyQuery = any

export function table(name: string): AnyQuery {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return (supabase as any).from(name)
}

type Row = Record<string, unknown>

/** Select live (non-soft-deleted) rows for a user, with extra filters. */
export async function selectRows<T = Row>(
  tableName: string,
  userId: string,
  build?: (q: AnyQuery) => AnyQuery,
  opts: { includeDeleted?: boolean; userColumn?: string } = {},
): Promise<T[]> {
  let q = table(tableName).select('*').eq(opts.userColumn ?? 'user_id', userId)
  if (!opts.includeDeleted) q = q.is('deleted_at', null)
  if (build) q = build(q)
  const { data, error } = await q
  throwIfError(error)
  return (data ?? []) as T[]
}

/** Select one live row by id (RLS still applies), or null. */
export async function selectRow<T = Row>(
  tableName: string,
  id: string,
  opts: { includeDeleted?: boolean } = {},
): Promise<T | null> {
  let q = table(tableName).select('*').eq('id', id)
  if (!opts.includeDeleted) q = q.is('deleted_at', null)
  const { data, error } = await q.maybeSingle()
  throwIfError(error)
  return (data ?? null) as T | null
}

export async function insertRow<T = Row>(tableName: string, row: Row): Promise<T> {
  const { data, error } = await table(tableName).insert(row).select('*').single()
  throwIfError(error)
  return data as T
}

/** Insert, ignoring a primary-key conflict (insert-if-absent seeding). */
export async function insertRowIfAbsent(
  tableName: string,
  row: Row,
): Promise<{ inserted: boolean }> {
  const { error } = await table(tableName).insert(row)
  if (error) {
    if ((error as { code?: string }).code === '23505') return { inserted: false }
    throwIfError(error)
  }
  return { inserted: true }
}

export async function updateRow<T = Row>(
  tableName: string,
  id: string,
  patch: Row,
): Promise<T> {
  const { data, error } = await table(tableName)
    .update({ ...patch, updated_at: new Date().toISOString() })
    .eq('id', id)
    .select('*')
    .maybeSingle()
  throwIfError(error)
  if (!data) {
    const err = new Error('Row not found') as OnlineError
    err.code = 'PGRST116'
    throw err
  }
  return data as T
}

/** Update every row matching a filter (e.g. cascade project_id = null). */
export async function updateRowsWhere(
  tableName: string,
  column: string,
  value: unknown,
  patch: Row,
): Promise<void> {
  const { error } = await table(tableName)
    .update({ ...patch, updated_at: new Date().toISOString() })
    .eq(column, value)
  throwIfError(error)
}

export async function softDeleteRow(tableName: string, id: string): Promise<void> {
  const now = new Date().toISOString()
  const { error } = await table(tableName)
    .update({ deleted_at: now, updated_at: now })
    .eq('id', id)
  throwIfError(error)
}

export async function hardDeleteRow(tableName: string, id: string): Promise<void> {
  const { error } = await table(tableName).delete().eq('id', id)
  throwIfError(error)
}

/** Natural-key upsert (daily_records user+date, habit_logs goal+date, …). */
export async function upsertRow<T = Row>(
  tableName: string,
  row: Row,
  onConflict: string,
): Promise<T> {
  const { data, error } = await table(tableName)
    .upsert(row, { onConflict })
    .select('*')
    .single()
  throwIfError(error)
  return data as T
}
