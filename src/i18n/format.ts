import type { Locale } from './message'

export const intlLocale = (locale: Locale) => (locale === 'fr' ? 'fr-FR' : 'en-US')
export const speechLocale = (locale: Locale) => (locale === 'fr' ? 'fr-FR' : 'en-US')
export const firstDayOfWeek = (locale: Locale) => (locale === 'fr' ? 1 : 0)

function asDate(value: Date | string | number): Date {
  return value instanceof Date ? value : new Date(value)
}

export function formatDate(
  locale: Locale,
  value: Date | string | number,
  options: Intl.DateTimeFormatOptions = { dateStyle: 'medium' },
  timeZone?: string,
): string {
  return new Intl.DateTimeFormat(intlLocale(locale), { ...options, timeZone }).format(asDate(value))
}

export function formatTime(
  locale: Locale,
  value: Date | string | number,
  timeZone?: string,
): string {
  return new Intl.DateTimeFormat(intlLocale(locale), {
    hour: locale === 'fr' ? '2-digit' : 'numeric',
    minute: '2-digit',
    hourCycle: locale === 'fr' ? 'h23' : 'h12',
    timeZone,
  }).format(asDate(value))
}

export function formatDateTime(
  locale: Locale,
  value: Date | string | number,
  timeZone?: string,
): string {
  return new Intl.DateTimeFormat(intlLocale(locale), {
    dateStyle: 'medium',
    timeStyle: 'short',
    hourCycle: locale === 'fr' ? 'h23' : 'h12',
    timeZone,
  }).format(asDate(value))
}

export function formatRelativeTime(
  locale: Locale,
  value: Date | string | number,
  now: Date | string | number = new Date(),
): string {
  const diffSeconds = Math.round((asDate(value).getTime() - asDate(now).getTime()) / 1000)
  const abs = Math.abs(diffSeconds)
  const units: Array<[Intl.RelativeTimeFormatUnit, number]> = [
    ['year', 31_536_000],
    ['month', 2_592_000],
    ['week', 604_800],
    ['day', 86_400],
    ['hour', 3_600],
    ['minute', 60],
    ['second', 1],
  ]
  const [unit, seconds] = units.find(([, size]) => abs >= size) ?? ['second', 1]
  return new Intl.RelativeTimeFormat(intlLocale(locale), { numeric: 'auto' }).format(
    Math.round(diffSeconds / seconds),
    unit,
  )
}

export function formatNumber(
  locale: Locale,
  value: number,
  options: Intl.NumberFormatOptions = {},
): string {
  return new Intl.NumberFormat(intlLocale(locale), options).format(value)
}

export function formatCurrency(
  locale: Locale,
  value: number,
  currency = 'USD',
  options: Intl.NumberFormatOptions = {},
): string {
  try {
    return new Intl.NumberFormat(intlLocale(locale), {
      style: 'currency',
      currency,
      ...options,
    }).format(value)
  } catch {
    return `${formatNumber(locale, value, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${currency}`
  }
}

export function formatPercent(locale: Locale, value: number, maximumFractionDigits = 0): string {
  return new Intl.NumberFormat(intlLocale(locale), {
    style: 'percent',
    maximumFractionDigits,
  }).format(value)
}

export function formatList(locale: Locale, values: readonly string[]): string {
  return new Intl.ListFormat(intlLocale(locale), { style: 'long', type: 'conjunction' }).format(values)
}

export function compareLocalized(locale: Locale, a: string, b: string): number {
  return new Intl.Collator(intlLocale(locale), { sensitivity: 'base', numeric: true }).compare(a, b)
}

export function foldForSearch(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase()
    .trim()
}

export function matchesSearch(query: string, ...values: Array<string | null | undefined>): boolean {
  const foldedQuery = foldForSearch(query)
  if (!foldedQuery) return true
  return values.some((value) => value != null && foldForSearch(value).includes(foldedQuery))
}

/** Parse user-entered numbers accepting French decimal commas and grouping spaces. */
export function parseLocalizedNumber(value: string): number {
  const cleaned = value
    .trim()
    .replace(/[\s\u00a0\u202f']/g, '')
    .replace(',', '.')
  if (!cleaned) return Number.NaN
  return Number(cleaned)
}

export function localizedWeekdayNames(locale: Locale, style: 'short' | 'long' = 'short'): string[] {
  const formatter = new Intl.DateTimeFormat(intlLocale(locale), { weekday: style, timeZone: 'UTC' })
  // 2024-01-01 was a Monday; rotate for Sunday-first English calendars.
  const mondayFirst = Array.from({ length: 7 }, (_, i) =>
    formatter.format(new Date(Date.UTC(2024, 0, 1 + i))),
  )
  return locale === 'fr' ? mondayFirst : [mondayFirst[6], ...mondayFirst.slice(0, 6)]
}

export function localizedMonthNames(locale: Locale, style: 'short' | 'long' = 'long'): string[] {
  const formatter = new Intl.DateTimeFormat(intlLocale(locale), { month: style, timeZone: 'UTC' })
  return Array.from({ length: 12 }, (_, i) => formatter.format(new Date(Date.UTC(2024, i, 1))))
}
