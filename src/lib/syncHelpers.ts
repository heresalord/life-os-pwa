/**
 * Pure sync & deterministic ID helpers with zero external dependencies
 * so they can be imported directly by both the app and Node unit tests.
 */

// Exponential backoff: 5s, 30s, 2m, 10m (capped at 10m)
export function getBackoffMs(attempts: number): number {
  if (attempts <= 1) return 5_000
  if (attempts === 2) return 30_000
  if (attempts === 3) return 120_000
  return 600_000
}

/**
 * Classify whether a sync error is permanent (4xx validation/RLS/schema)
 * vs transient (network offline, timeout, 5xx, rate-limit, expired JWT).
 * Only permanent errors should move an outbox item to `blocked`.
 */
export function isPermanentSyncError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false
  const e = err as {
    status?: number
    statusCode?: number
    code?: string
    message?: string
    details?: string
    hint?: string
  }

  const status = typeof e.status === 'number' ? e.status : e.statusCode
  if (typeof status === 'number') {
    if (status >= 500 || status === 0 || status === 401 || status === 408 || status === 429) {
      return false
    }
    if (status >= 400 && status < 500) {
      return true
    }
  }

  const code = (e.code ?? '').toUpperCase()
  if (code) {
    // Expired JWT -> transient (token refresh recovers)
    if (code === 'PGRST301') return false
    // RLS / permission / schema / constraint errors -> permanent
    if (
      code === '42501' ||
      code === '42703' ||
      code === '42P01' ||
      code === '42883' ||
      code === 'PGRST204' ||
      code.startsWith('PGRST1') ||
      code.startsWith('22') ||
      code.startsWith('23')
    ) {
      return true
    }
    // Transient PG / network codes
    if (
      code === '40001' ||
      code === '40P01' ||
      code.startsWith('08') ||
      code.startsWith('53') ||
      code.startsWith('57')
    ) {
      return false
    }
  }

  const msg = `${e.message ?? ''} ${e.details ?? ''}`.toLowerCase()
  if (
    msg.includes('failed to fetch') ||
    msg.includes('networkerror') ||
    msg.includes('load failed') ||
    msg.includes('network request failed') ||
    msg.includes('timeout') ||
    msg.includes('aborted') ||
    msg.includes('jwt expired')
  ) {
    return false
  }

  if (
    msg.includes('row-level security') ||
    msg.includes('permission denied') ||
    msg.includes('violates') ||
    msg.includes('invalid input syntax') ||
    msg.includes('does not exist') ||
    msg.includes('could not find the')
  ) {
    return true
  }

  return false
}

export function parseDeltaCursor(cursor: string | null | undefined): {
  ts: string | null
  id: string | null
} {
  if (!cursor) return { ts: null, id: null }
  const pipeIdx = cursor.indexOf('|')
  if (pipeIdx > 0) {
    return {
      ts: cursor.slice(0, pipeIdx),
      id: cursor.slice(pipeIdx + 1) || null,
    }
  }
  return { ts: cursor, id: null }
}

export function formatDeltaCursor(updatedAt: string, id: string): string {
  return `${updatedAt}|${id}`
}

/**
 * Deterministic UUID derived from (templateId, date) so concurrent devices
 * seeding the same recurring task converge on the same primary key via upsert.
 */
export async function deterministicRecurringTaskId(
  templateId: string,
  date: string
): Promise<string> {
  const input = new TextEncoder().encode(`kairo:recurring:${templateId}:${date}`)
  const hashBuffer = await crypto.subtle.digest('SHA-256', input)
  const bytes = new Uint8Array(hashBuffer).slice(0, 16)
  // Set RFC 4122 version 4 & variant bits so Postgres uuid column accepts it cleanly
  bytes[6] = (bytes[6] & 0x0f) | 0x40
  bytes[8] = (bytes[8] & 0x3f) | 0x80
  const hex = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`
}
