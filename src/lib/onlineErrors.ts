/**
 * Pure error helpers for the online-first data layer, kept separate
 * from online.ts so they stay unit-testable without a Supabase client.
 */

export interface OnlineError extends Error {
  code?: string
  status?: number
}

/** Throw a real Error carrying the PostgREST code/status for normalizeError. */
export function throwIfError(error: unknown): void {
  if (!error) return
  const like = error as { message?: string; code?: string; status?: number }
  const err = new Error(like.message || 'Request failed') as OnlineError
  err.code = like.code
  err.status = like.status
  throw err
}

/** True when an RPC/function does not exist yet (migration not deployed). */
export function isMissingFunctionError(error: unknown): boolean {
  const like = (error ?? {}) as { code?: string; message?: string }
  return (
    like.code === 'PGRST202' ||
    like.code === '42883' ||
    /could not find the function|function .* does not exist/i.test(like.message ?? '')
  )
}
