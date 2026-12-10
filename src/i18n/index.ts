import { useCallback, useEffect, useMemo } from 'react'
import { useAppStore } from '../store/useAppStore'
import en from './locales/en.json'
import fr from './locales/fr.json'
import {
  formatMessage,
  getMessage,
  normalizeLocale,
  type Locale,
  type MessageParams,
} from './message'
import * as formatters from './format'

export type { Locale, MessageParams }
export * from './format'
export { detectLocale, normalizeLocale } from './message'

type DotKeys<T> = {
  [K in keyof T & string]: T[K] extends Record<string, unknown>
    ? `${K}.${DotKeys<T[K]>}`
    : K
}[keyof T & string]

export type TranslationKey = DotKeys<typeof en>
export type Translate = (
  key: TranslationKey | (string & {}),
  paramsOrDefault?: MessageParams | string,
  defaultValue?: string,
) => string

const catalogs: Record<Locale, unknown> = { en, fr }
const warnedKeys = new Set<string>()

export function translate(
  localeInput: string,
  key: string,
  paramsOrDefault?: MessageParams | string,
  defaultValue?: string,
): string {
  const locale = normalizeLocale(localeInput)
  const params = typeof paramsOrDefault === 'object' ? paramsOrDefault : {}
  const fallback = typeof paramsOrDefault === 'string' ? paramsOrDefault : defaultValue
  const message = getMessage(catalogs[locale], key) ?? getMessage(catalogs.en, key) ?? fallback ?? key

  if (import.meta.env?.DEV && !getMessage(catalogs[locale], key) && !warnedKeys.has(`${locale}:${key}`)) {
    warnedKeys.add(`${locale}:${key}`)
    console.warn(`[i18n] Missing ${locale} translation: ${key}`)
  }
  return formatMessage(message, locale, params)
}

export function translateCurrent(key: string): string {
  return translate(useAppStore.getState().locale, key)
}

export function applyDocumentLocale(localeInput: string): Locale {
  const locale = normalizeLocale(localeInput)
  if (typeof document !== 'undefined') {
    document.documentElement.lang = locale === 'fr' ? 'fr' : 'en'
    document.title = 'Kairo'
    const description = document.querySelector('meta[name="description"]')
    if (description) {
      description.setAttribute(
        'content',
        locale === 'fr'
          ? 'Capturez ce qui compte, au moment où ça compte'
          : 'Capture what matters, when it matters',
      )
    }
  }
  return locale
}

export function useTranslation() {
  const localeInput = useAppStore((state) => state.locale)
  const setLocaleInput = useAppStore((state) => state.setLocale)
  const locale = normalizeLocale(localeInput)

  useEffect(() => {
    applyDocumentLocale(locale)
  }, [locale])

  const setLocale = useCallback(
    (next: Locale | string) => setLocaleInput(normalizeLocale(next)),
    [setLocaleInput],
  )

  const t = useCallback<Translate>(
    (key, paramsOrDefault, defaultValue) => translate(locale, key, paramsOrDefault, defaultValue),
    [locale],
  )

  const boundFormatters = useMemo(
    () => ({
      formatDate: (value: Date | string | number, options?: Intl.DateTimeFormatOptions, timeZone?: string) =>
        formatters.formatDate(locale, value, options, timeZone),
      formatTime: (value: Date | string | number, timeZone?: string) =>
        formatters.formatTime(locale, value, timeZone),
      formatDateTime: (value: Date | string | number, timeZone?: string) =>
        formatters.formatDateTime(locale, value, timeZone),
      formatRelativeTime: (value: Date | string | number, now?: Date | string | number) =>
        formatters.formatRelativeTime(locale, value, now),
      formatNumber: (value: number, options?: Intl.NumberFormatOptions) =>
        formatters.formatNumber(locale, value, options),
      formatCurrency: (value: number, currency?: string, options?: Intl.NumberFormatOptions) =>
        formatters.formatCurrency(locale, value, currency, options),
      formatPercent: (value: number, maximumFractionDigits?: number) =>
        formatters.formatPercent(locale, value, maximumFractionDigits),
      formatList: (values: readonly string[]) => formatters.formatList(locale, values),
    }),
    [locale],
  )

  return { t, locale, setLocale, ...boundFormatters }
}
