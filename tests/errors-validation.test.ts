import test from 'node:test'
import assert from 'node:assert/strict'
import { normalizeError } from '../src/lib/errors.ts'
import { redact } from '../src/lib/logger.ts'
import { validateAmount, validateCalendarDate, validateTimeRange, validateUsername } from '../src/lib/validation.ts'

test('server errors map to localized keys without leaking raw messages', () => {
  assert.equal(normalizeError({ status: 401, message: 'bad jwt secret' }).messageKey, 'errors.auth')
  assert.equal(normalizeError({ code: '23505', message: 'duplicate key value' }).kind, 'conflict')
  assert.equal(normalizeError(new TypeError('Failed to fetch')).retryable, true)
})

test('logger redacts sensitive fields, emails, and bearer tokens', () => {
  const out = redact({ email: 'a@example.com', token: 'abc', note: 'mail b@example.com Bearer xyz' }) as Record<string, string>
  assert.equal(out.email, '[redacted]')
  assert.equal(out.token, '[redacted]')
  assert.match(out.note, /\[email\]/)
  assert.match(out.note, /Bearer \[redacted\]/)
})

test('domain validation catches invalid finance/date/time/username values', () => {
  assert.equal(validateAmount(-1).length, 1)
  assert.equal(validateAmount(0, { allowZero: true }).length, 0)
  assert.equal(validateCalendarDate('2026-02-30').length, 1)
  assert.equal(validateTimeRange('10:00', '09:00')[0].messageKey, 'validation.end_after_start')
  assert.equal(validateUsername('Rock!').length, 1)
})
