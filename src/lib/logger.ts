const SENSITIVE_KEY = /(token|password|secret|authorization|cookie|email|phone|recovery|pin|key)/i
const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi
const BEARER = /Bearer\s+[A-Za-z0-9._~+/-]+=*/gi

export function redact(value: unknown, depth = 0): unknown {
  if (depth > 4) return '[truncated]'
  if (typeof value === 'string') {
    return value.replace(EMAIL, '[email]').replace(BEARER, 'Bearer [redacted]').slice(0, 500)
  }
  if (Array.isArray(value)) return value.slice(0, 20).map((item) => redact(item, depth + 1))
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([key, child]) => [
        key,
        SENSITIVE_KEY.test(key) ? '[redacted]' : redact(child, depth + 1),
      ]),
    )
  }
  return value
}

function log(level: 'debug' | 'info' | 'warn' | 'error', scope: string, message: string, meta?: unknown) {
  if (!import.meta.env?.DEV && level === 'debug') return
  const payload = meta === undefined ? undefined : redact(meta)
  const method = level === 'debug' ? console.debug : console[level]
  if (payload === undefined) method(`[kairo:${scope}] ${message}`)
  else method(`[kairo:${scope}] ${message}`, payload)
}

export const logger = {
  debug: (scope: string, message: string, meta?: unknown) => log('debug', scope, message, meta),
  info: (scope: string, message: string, meta?: unknown) => log('info', scope, message, meta),
  warn: (scope: string, message: string, meta?: unknown) => log('warn', scope, message, meta),
  error: (scope: string, message: string, meta?: unknown) => log('error', scope, message, meta),
}
