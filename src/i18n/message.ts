export type Locale = 'en' | 'fr'
export type MessageParams = Record<string, string | number | boolean | null | undefined>

export function normalizeLocale(value: string | null | undefined): Locale {
  return value?.toLowerCase().startsWith('fr') ? 'fr' : 'en'
}

export function detectLocale(
  stored?: string | null,
  languages: readonly string[] = typeof navigator !== 'undefined' ? navigator.languages : [],
): Locale {
  if (stored) return normalizeLocale(stored)
  for (const language of languages) {
    if (language.toLowerCase().startsWith('fr')) return 'fr'
    if (language.toLowerCase().startsWith('en')) return 'en'
  }
  return 'en'
}

function findMatchingBrace(input: string, openIndex: number): number {
  let depth = 0
  for (let i = openIndex; i < input.length; i += 1) {
    if (input[i] === '{') depth += 1
    if (input[i] === '}') {
      depth -= 1
      if (depth === 0) return i
    }
  }
  return -1
}

function parseOptions(input: string): Map<string, string> {
  const options = new Map<string, string>()
  let i = 0
  while (i < input.length) {
    while (/\s/.test(input[i] ?? '')) i += 1
    const nameStart = i
    while (i < input.length && !/[\s{]/.test(input[i])) i += 1
    const name = input.slice(nameStart, i)
    while (/\s/.test(input[i] ?? '')) i += 1
    if (!name || input[i] !== '{') break
    const end = findMatchingBrace(input, i)
    if (end === -1) break
    options.set(name, input.slice(i + 1, end))
    i = end + 1
  }
  return options
}

/**
 * Small ICU MessageFormat subset used by Kairo catalogs:
 * - `{name}` and legacy `{{name}}` interpolation
 * - `{count, plural, =0 {No items} one {One item} other {# items}}`
 * - `{kind, select, task {Task} other {Item}}`
 * Nested messages are supported. `#` is locale-formatted inside plurals.
 */
export function formatMessage(
  message: string,
  locale: Locale,
  params: MessageParams = {},
): string {
  let output = ''
  let i = 0

  while (i < message.length) {
    if (message.startsWith('{{', i)) {
      const end = message.indexOf('}}', i + 2)
      if (end !== -1) {
        const name = message.slice(i + 2, end).trim()
        output += params[name] == null ? '' : String(params[name])
        i = end + 2
        continue
      }
    }

    if (message[i] !== '{') {
      output += message[i]
      i += 1
      continue
    }

    const end = findMatchingBrace(message, i)
    if (end === -1) {
      output += message.slice(i)
      break
    }

    const body = message.slice(i + 1, end)
    const firstComma = body.indexOf(',')
    if (firstComma === -1) {
      const name = body.trim()
      output += params[name] == null ? '' : String(params[name])
      i = end + 1
      continue
    }

    const name = body.slice(0, firstComma).trim()
    const rest = body.slice(firstComma + 1).trimStart()
    const secondComma = rest.indexOf(',')
    const type = (secondComma === -1 ? rest : rest.slice(0, secondComma)).trim()
    const options = parseOptions(secondComma === -1 ? '' : rest.slice(secondComma + 1))
    const value = params[name]

    if (type === 'plural') {
      const numeric = typeof value === 'number' ? value : Number(value ?? 0)
      const exact = options.get(`=${numeric}`)
      const category = new Intl.PluralRules(locale === 'fr' ? 'fr-FR' : 'en-US').select(numeric)
      const selected = exact ?? options.get(category) ?? options.get('other') ?? ''
      const formattedNumber = new Intl.NumberFormat(locale === 'fr' ? 'fr-FR' : 'en-US').format(numeric)
      output += formatMessage(selected.replaceAll('#', formattedNumber), locale, params)
    } else if (type === 'select') {
      const selected = options.get(String(value ?? '')) ?? options.get('other') ?? ''
      output += formatMessage(selected, locale, params)
    } else {
      output += value == null ? '' : String(value)
    }
    i = end + 1
  }

  return output
}

export function getMessage(catalog: unknown, key: string): string | undefined {
  let current: unknown = catalog
  for (const part of key.split('.')) {
    if (!current || typeof current !== 'object' || !(part in current)) return undefined
    current = (current as Record<string, unknown>)[part]
  }
  return typeof current === 'string' ? current : undefined
}
