import { toZonedTime, format } from 'date-fns-tz'
import { format as dateFnsFormat, differenceInCalendarDays } from 'date-fns'
import { isValidTimeZone, isCalendarDate } from './domainHelpers.ts'

export {
  isValidTimeZone,
  isCalendarDate,
  addCalendarDays,
  diffCalendarDays,
  calendarDayOfWeek,
} from './domainHelpers.ts'

/** Device timezone, falling back to UTC when Intl cannot resolve one. */
export function deviceTimeZone(): string {
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone
  return isValidTimeZone(tz) ? tz : 'UTC'
}

/** A stored/profile timezone if valid, otherwise the device timezone. */
export function resolveTimeZone(tz: string | null | undefined): string {
  return isValidTimeZone(tz) ? tz : deviceTimeZone()
}

/**
 * Returns the user's local date as a YYYY-MM-DD string in `timezone`.
 * Invalid timezones fall back to the device timezone instead of throwing.
 * ALWAYS use this — never use new Date().toISOString().slice(0,10)
 */
export function getUserLocalDate(timezone: string, date: Date = new Date()): string {
  const tz = resolveTimeZone(timezone)
  const zoned = toZonedTime(date, tz)
  return format(zoned, 'yyyy-MM-dd', { timeZone: tz })
}

/** Wall-clock HH:MM in `timezone` for an instant. */
export function getUserLocalTime(timezone: string, date: Date = new Date()): string {
  const tz = resolveTimeZone(timezone)
  return format(toZonedTime(date, tz), 'HH:mm', { timeZone: tz })
}

/**
 * Milliseconds until the next midnight in `timezone` (for rollover timers).
 * Computed from the zoned wall clock; DST transitions make it approximate
 * by at most the DST shift, which is fine for a re-check timer.
 */
export function msUntilMidnight(timezone: string, date: Date = new Date()): number {
  const tz = resolveTimeZone(timezone)
  const zoned = toZonedTime(date, tz)
  const elapsed =
    ((zoned.getHours() * 60 + zoned.getMinutes()) * 60 + zoned.getSeconds()) * 1000 +
    zoned.getMilliseconds()
  return Math.max(1000, 86_400_000 - elapsed)
}

/** Display a YYYY-MM-DD string with any date-fns format pattern */
export function displayDate(dateStr: string, formatStr = 'MMM d, yyyy'): string {
  if (!isCalendarDate(dateStr)) return dateStr
  const [y, m, d] = dateStr.split('-').map(Number)
  return dateFnsFormat(new Date(y, m - 1, d), formatStr)
}

/**
 * Context-aware timestamp for "last edited" labels.
 *
 * - today          → "2:14 PM"
 * - yesterday      → "Yesterday"
 * - within 7 days  → "Tuesday"
 * - older          → "Sep 3"  (appends year when it differs from this year)
 */
export function formatEditedAt(iso: string): string {
  const date = new Date(iso)
  const now = new Date()
  const diff = differenceInCalendarDays(now, date)

  if (diff === 0) return dateFnsFormat(date, 'h:mm aa')
  if (diff === 1) return 'Yesterday'
  if (diff < 7)  return dateFnsFormat(date, 'EEEE')        // e.g. "Tuesday"
  if (date.getFullYear() === now.getFullYear()) return dateFnsFormat(date, 'MMM d') // e.g. "Sep 3"
  return dateFnsFormat(date, 'MMM d, yyyy')                // e.g. "Sep 3, 2025"
}
