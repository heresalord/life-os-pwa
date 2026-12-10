/** Pure domain helpers (calendar, streaks, recurrence, validation).
 * Extracted from the former syncHelpers during the online-first refactor;
 * no offline/sync logic remains here. */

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

// ── Deterministic IDs (natural-key / idempotency convergence) ────────────────

/** Deterministic UUID from a scope + parts; concurrent devices converge. */
export async function deterministicId(scope: string, ...parts: string[]): Promise<string> {
  const input = new TextEncoder().encode(`kairo:${scope}:${parts.join(':')}`)
  const hashBuffer = await crypto.subtle.digest('SHA-256', input)
  const bytes = new Uint8Array(hashBuffer).slice(0, 16)
  bytes[6] = (bytes[6] & 0x0f) | 0x40
  bytes[8] = (bytes[8] & 0x3f) | 0x80
  const hex = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`
}

/** daily_records is unique by (user_id, date): derive the PK from the natural key. */
export const deterministicDailyRecordId = (userId: string, date: string) =>
  deterministicId('daily_record', userId, date)

/** habit_logs is unique by (goal_id, date): derive the PK from the natural key. */
export const deterministicHabitLogId = (goalId: string, date: string) =>
  deterministicId('habit_log', goalId, date)

/** Same source task carried to the same date on two devices = same row. */
export const deterministicCarryOverId = (userId: string, sourceTaskId: string, toDate: string) =>
  deterministicId('carry_over', userId, sourceTaskId, toDate)

/** Transfer legs derived from one transfer/idempotency id. */
export const deterministicTransferLegId = (transferId: string, leg: 'out' | 'in') =>
  deterministicId('transfer', transferId, leg)

/** Split-off agenda occurrence derived from series + date. */
export const deterministicAgendaOccurrenceId = (seriesId: string, date: string) =>
  deterministicId('agenda_occurrence', seriesId, date)

// ── Calendar-date helpers (canonical YYYY-MM-DD arithmetic) ──────────────────

export function isCalendarDate(s: unknown): s is string {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false
  const [y, m, d] = s.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d))
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d
}

/** Add days to a YYYY-MM-DD date using UTC arithmetic (no DST/timezone drift). */
export function addCalendarDays(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d + days))
  return dt.toISOString().slice(0, 10)
}

export function diffCalendarDays(a: string, b: string): number {
  const pa = a.split('-').map(Number)
  const pb = b.split('-').map(Number)
  return Math.round(
    (Date.UTC(pa[0], pa[1] - 1, pa[2]) - Date.UTC(pb[0], pb[1] - 1, pb[2])) / 86_400_000
  )
}

/** Day of week (0=Sun) for a calendar date, timezone-independent. */
export function calendarDayOfWeek(dateStr: string): number {
  const [y, m, d] = dateStr.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay()
}

export function isValidTimeZone(tz: unknown): tz is string {
  if (typeof tz !== 'string' || !tz.trim()) return false
  try {
    Intl.DateTimeFormat(undefined, { timeZone: tz })
    return true
  } catch {
    return false
  }
}

// ── Habit streaks (derived from logs, never trusted from denormalized state) ─

export interface HabitScheduleLike {
  frequency?: string
  days?: number[]
}

/**
 * Derive streak + last check-in from habit logs.
 * - Only scheduled days count; unscheduled check-ins neither inflate nor
 *   break the streak (but do count as last check-in: it is a fact).
 * - A missed scheduled day breaks the streak; today not yet checked does not.
 * - Future-dated logs are ignored. value > 0 is a check-in (counts allowed).
 */
export function calculateHabitStreak(
  logs: Array<{ date: string; value: number; deleted_at?: string | null }>,
  schedule: HabitScheduleLike | null | undefined,
  todayStr: string
): { streak: number; lastCheckin: string | null } {
  const checked = new Set<string>()
  for (const l of logs) {
    if (l.deleted_at) continue
    if (l.value > 0 && isCalendarDate(l.date) && l.date <= todayStr) checked.add(l.date)
  }
  if (checked.size === 0) return { streak: 0, lastCheckin: null }
  const lastCheckin = [...checked].sort().at(-1) ?? null

  const days = Array.isArray(schedule?.days) ? schedule.days : []
  const isScheduled = (dateStr: string) =>
    days.length === 0 || days.includes(calendarDayOfWeek(dateStr))

  let streak = 0
  let cursor = todayStr
  // Walk back at most ~5 years of scheduled days.
  for (let i = 0; i < 2000; i++) {
    if (isScheduled(cursor)) {
      if (checked.has(cursor)) {
        streak++
      } else if (cursor !== todayStr) {
        break // missed scheduled day (today may still be pending)
      }
    }
    cursor = addCalendarDays(cursor, -1)
    // Stop once we are before the earliest check-in and streak is broken/complete.
    if (streak > 0 && cursor < [...checked].sort()[0]) break
  }
  return { streak, lastCheckin }
}

// ── Recurring tasks ──────────────────────────────────────────────────────────

export interface RecurringTemplateLike {
  repeat: string
  days?: number[]
  day_of_week?: number
  day_of_month?: number
  ordinal?: number
  weekday?: number
}

function lastDayOfMonth(year: number, month1: number): number {
  return new Date(Date.UTC(year, month1, 0)).getUTCDate()
}

export function shouldRecurOn(template: RecurringTemplateLike, dateStr: string): boolean {
  if (!isCalendarDate(dateStr)) return false
  const [year, month, dom] = dateStr.split('-').map(Number)
  const dow = calendarDayOfWeek(dateStr)
  switch (template.repeat) {
    case 'daily':
      return true
    case 'weekdays':
      return dow >= 1 && dow <= 5
    case 'weekends':
      return dow === 0 || dow === 6
    case 'weekly': {
      const days = template.days?.length
        ? template.days
        : template.day_of_week !== undefined
          ? [template.day_of_week]
          : []
      return days.includes(dow)
    }
    case 'monthly': {
      const target = template.day_of_month ?? 1
      if (target === -1) return dom === lastDayOfMonth(year, month)
      // Anchors on the 29th–31st clamp to the last day of short months
      // instead of silently skipping the month entirely.
      return dom === Math.min(target, lastDayOfMonth(year, month))
    }
    case 'monthly_ordinal': {
      if (template.ordinal === undefined || template.weekday === undefined) return false
      if (dow !== template.weekday) return false
      if (template.ordinal === -1) return dom + 7 > lastDayOfMonth(year, month)
      return Math.ceil(dom / 7) === template.ordinal
    }
    default:
      return false
  }
}

// ── Carry-over planning ──────────────────────────────────────────────────────

export interface CarryOverTaskLike {
  id: string
  date: string
  title: string
  completed?: boolean
  skipped?: boolean
  carried_from?: string | null
  deleted_at?: string | null
}

/**
 * Plan a (possibly multi-day) carry-over into `toDate`: every incomplete,
 * non-tombstoned task from earlier dates is a candidate, deduped by origin
 * (carried_from + title) keeping the most recent copy, and skipped when a
 * copy already exists on/after its date that was completed or skipped, or
 * when `toDate` already holds a copy from the same origin. Same-title
 * unrelated tasks never block each other: origin, not title alone, dedupes.
 */
export function planCarryOver<T extends CarryOverTaskLike>(
  allTasks: T[],
  toDate: string
): T[] {
  const originKey = (t: CarryOverTaskLike) => `${t.carried_from || t.date}::${t.title}`
  const resolvedOrigins = new Set<string>()
  const presentOnTarget = new Set<string>()
  for (const t of allTasks) {
    if (t.deleted_at) continue
    if (t.date === toDate) presentOnTarget.add(originKey(t))
    if ((t.completed || t.skipped) && t.date < toDate) resolvedOrigins.add(originKey(t))
  }
  const byOrigin = new Map<string, T>()
  for (const t of allTasks) {
    if (t.deleted_at || t.completed || t.skipped) continue
    if (t.date >= toDate) continue
    const key = originKey(t)
    if (presentOnTarget.has(key) || resolvedOrigins.has(key)) continue
    const prev = byOrigin.get(key)
    if (!prev || t.date > prev.date) byOrigin.set(key, t)
  }
  return [...byOrigin.values()].sort((a, b) => a.date.localeCompare(b.date))
}

// ── Agenda recurrence + validation ───────────────────────────────────────────

export interface AgendaRecurrenceLike {
  type?: string
  days?: number[]
  end_date?: string | null
  /** Occurrence dates removed from the series (exceptions, no schema change). */
  exceptions?: string[]
}

export function doesAgendaRecurOn(
  block: { date: string; recurrence?: AgendaRecurrenceLike | null },
  targetDate: string
): boolean {
  const rec = block.recurrence
  if (!rec || !isCalendarDate(targetDate) || !isCalendarDate(block.date)) return false
  if (targetDate < block.date) return false
  if (rec.end_date && targetDate > rec.end_date) return false
  if (Array.isArray(rec.exceptions) && rec.exceptions.includes(targetDate)) return false
  const dow = calendarDayOfWeek(targetDate)
  switch (rec.type) {
    case 'daily':
      return true
    case 'weekdays':
      return dow >= 1 && dow <= 5
    case 'weekly': {
      if (Array.isArray(rec.days) && rec.days.length > 0) return rec.days.includes(dow)
      return dow === calendarDayOfWeek(block.date)
    }
    case 'monthly':
      // Clamp 29th–31st anchors to short months' last day (see recurring tasks).
      return (
        Number(targetDate.slice(8)) ===
        Math.min(
          Number(block.date.slice(8)),
          lastDayOfMonth(Number(targetDate.slice(0, 4)), Number(targetDate.slice(5, 7)))
        )
      )
    case 'yearly':
      return targetDate.slice(5) === block.date.slice(5) ||
        // Feb 29 anchors land on Feb 28 in non-leap years.
        (block.date.slice(5) === '02-29' && targetDate.slice(5) === '02-28' &&
          lastDayOfMonth(Number(targetDate.slice(0, 4)), 2) === 28)
    default:
      return false
  }
}

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/

/** Returns an error message, or null when the agenda block input is valid. */
export function validateAgendaBlockInput(input: {
  date: string
  start_time?: string | null
  end_time?: string | null
  all_day?: boolean
  recurrence?: AgendaRecurrenceLike | null
}): string | null {
  if (!isCalendarDate(input.date)) return 'Invalid date'
  if (!input.all_day) {
    if (!input.start_time || !TIME_RE.test(input.start_time)) return 'Invalid start time'
    if (!input.end_time || !TIME_RE.test(input.end_time)) return 'Invalid end time'
    if (input.end_time.slice(0, 5) <= input.start_time.slice(0, 5)) {
      return 'End time must be after start time'
    }
  }
  const rec = input.recurrence
  if (rec) {
    if (!['daily', 'weekdays', 'weekly', 'monthly', 'yearly'].includes(rec.type ?? '')) {
      return 'Invalid recurrence type'
    }
    if (rec.end_date != null && (!isCalendarDate(rec.end_date) || rec.end_date < input.date)) {
      return 'Recurrence end date must be on or after the start date'
    }
    if (rec.days && rec.days.some(d => !Number.isInteger(d) || d < 0 || d > 6)) {
      return 'Invalid recurrence days'
    }
  }
  return null
}

// ── Finance integrity ────────────────────────────────────────────────────────

export type TransactionType = 'income' | 'expense' | 'adjustment'

/**
 * Amount semantics (documented, evidence-based): income/expense amounts are
 * positive magnitudes; the sign comes from `type`. Adjustments are signed
 * deltas and may be negative (a negative adjustment must remain editable).
 * Fees, when present, are non-negative magnitudes. Credit wallets use the
 * same signed-balance convention as every other wallet (expense decreases
 * balance); net-worth presentation is a display concern, not a sign flip.
 */
export function validateTransactionInput(input: {
  type: string
  amount: number
  fee?: number | null
  category?: string | null
  date?: string
}): string | null {
  if (!['income', 'expense', 'adjustment'].includes(input.type)) return 'Invalid transaction type'
  if (!Number.isFinite(input.amount)) return 'Amount must be a number'
  if (input.type === 'adjustment') {
    if (input.amount === 0) return 'Adjustment amount must not be zero'
  } else if (input.amount <= 0) {
    return 'Amount must be greater than zero'
  }
  if (input.fee != null && (!Number.isFinite(input.fee) || input.fee < 0)) {
    return 'Fee must not be negative'
  }
  if (input.category != null && !input.category.trim()) return 'Category is required'
  if (input.date !== undefined && !isCalendarDate(input.date)) return 'Invalid date'
  return null
}

/** Signed balance delta of a transaction (fee always reduces the wallet). */
export function walletDelta(
  type: TransactionType,
  amount: number,
  operation: 'add' | 'remove' = 'add',
  fee = 0
): number {
  const base = type === 'expense' ? -amount : amount // income & signed adjustment
  const diff = base - Math.abs(fee)
  return operation === 'remove' ? -diff : diff
}

/** Ledger-derived balance: opening balance plus every live transaction delta. */
export function deriveWalletBalance(
  openingBalance: number,
  transactions: Array<{ type: string; amount: number; deleted_at?: string | null }>
): number {
  let balance = openingBalance
  for (const t of transactions) {
    if (t.deleted_at) continue
    if (t.type === 'income' || t.type === 'expense' || t.type === 'adjustment') {
      balance += walletDelta(t.type, Number(t.amount))
    }
  }
  return Math.round(balance * 100) / 100
}

// ── Notifications reconciliation ─────────────────────────────────────────────

