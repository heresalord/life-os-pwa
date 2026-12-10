export type ErrorKind =
  | 'auth'
  | 'permission'
  | 'not_found'
  | 'conflict'
  | 'validation'
  | 'network'
  | 'rate_limit'
  | 'unknown'

export interface NormalizedError {
  kind: ErrorKind
  /** i18n key; never show raw server messages to users. */
  messageKey: string
  code?: string
  retryable: boolean
}

interface ErrorLike {
  message?: unknown
  code?: unknown
  status?: unknown
  name?: unknown
}

export function normalizeError(error: unknown): NormalizedError {
  const like = (error && typeof error === 'object' ? error : {}) as ErrorLike
  const message = typeof like.message === 'string' ? like.message.toLowerCase() : ''
  const code = typeof like.code === 'string' ? like.code : undefined
  const status = typeof like.status === 'number' ? like.status : undefined

  if (status === 429 || code === 'over_request_rate_limit' || message.includes('rate limit')) {
    return { kind: 'rate_limit', messageKey: 'errors.rate_limit', code, retryable: true }
  }
  if (
    status === 401 ||
    code?.startsWith('auth_') ||
    message.includes('invalid login') ||
    message.includes('invalid credentials') ||
    message.includes('jwt') ||
    message.includes('session')
  ) {
    return { kind: 'auth', messageKey: 'errors.auth', code, retryable: false }
  }
  if (status === 403 || code === '42501' || message.includes('permission') || message.includes('row-level security')) {
    return { kind: 'permission', messageKey: 'errors.permission', code, retryable: false }
  }
  if (status === 404 || code === 'PGRST116' || message.includes('not found')) {
    return { kind: 'not_found', messageKey: 'errors.not_found', code, retryable: false }
  }
  if (status === 409 || code === '23505' || message.includes('duplicate') || message.includes('conflict')) {
    return { kind: 'conflict', messageKey: 'errors.conflict', code, retryable: false }
  }
  if (
    status === 400 ||
    status === 422 ||
    code?.startsWith('22') ||
    code?.startsWith('23') ||
    message.includes('invalid') ||
    message.includes('validation')
  ) {
    return { kind: 'validation', messageKey: 'errors.validation', code, retryable: false }
  }
  if (
    message.includes('failed to fetch') ||
    message.includes('network') ||
    message.includes('offline') ||
    like.name === 'TypeError'
  ) {
    return { kind: 'network', messageKey: 'errors.network', code, retryable: true }
  }
  return { kind: 'unknown', messageKey: 'errors.unknown', code, retryable: true }
}
