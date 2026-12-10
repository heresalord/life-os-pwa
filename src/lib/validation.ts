export interface ValidationIssue {
  field: string
  messageKey: string
}

const issue = (field: string, messageKey: string): ValidationIssue => ({ field, messageKey })

export function validateTitle(value: string, field = 'title', max = 300): ValidationIssue[] {
  const trimmed = value.trim()
  if (!trimmed) return [issue(field, 'validation.required')]
  if (trimmed.length > max) return [issue(field, 'validation.too_long')]
  return []
}

export function validateAmount(
  value: number,
  { field = 'amount', allowZero = false, allowNegative = false, max = 1_000_000_000 } = {},
): ValidationIssue[] {
  if (!Number.isFinite(value)) return [issue(field, 'validation.amount')]
  if (!allowNegative && value < 0) return [issue(field, 'validation.amount_positive')]
  if (!allowZero && value === 0) return [issue(field, 'validation.amount_positive')]
  if (Math.abs(value) > max) return [issue(field, 'validation.amount_too_large')]
  return []
}

export function validateCurrency(value: string, field = 'currency'): ValidationIssue[] {
  return /^[A-Z]{3}$/.test(value) ? [] : [issue(field, 'validation.currency')]
}

export function validateCalendarDate(value: string, field = 'date'): ValidationIssue[] {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return [issue(field, 'validation.date')]
  const date = new Date(`${value}T00:00:00Z`)
  return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value
    ? [issue(field, 'validation.date')]
    : []
}

export function validateTimeRange(start?: string | null, end?: string | null): ValidationIssue[] {
  const valid = (value?: string | null) => !value || /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/.test(value)
  if (!valid(start)) return [issue('start_time', 'validation.time')]
  if (!valid(end)) return [issue('end_time', 'validation.time')]
  if (end && !start) return [issue('start_time', 'validation.start_required')]
  if (start && end && end <= start) return [issue('end_time', 'validation.end_after_start')]
  return []
}

export function validateEmail(value: string, field = 'email'): ValidationIssue[] {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim()) ? [] : [issue(field, 'validation.email')]
}

export function validateUsername(value: string, field = 'username'): ValidationIssue[] {
  return /^[a-z0-9_]{3,30}$/.test(value) ? [] : [issue(field, 'validation.username')]
}

export function validateTextLength(value: string, field: string, max: number): ValidationIssue[] {
  return value.length > max ? [issue(field, 'validation.too_long')] : []
}
