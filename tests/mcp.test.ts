import test from 'node:test'
import assert from 'node:assert/strict'

// Pure MCP core (no Deno/Supabase imports) + frontend scope mirror.
import {
  ALL_SCOPES,
  TOOL_REGISTRY,
  assertExpectedUpdatedAt,
  assertNoteAccessible,
  assertOwned,
  auditSummary,
  authorizeTool,
  canonicalJson,
  checkGrant,
  clampPagination,
  decideIdempotency,
  hasScope,
  idempotencyHash,
  isPinLocked,
  isRateLimited,
  mapError,
  McpToolError,
  rateLimitFor,
  requireIdempotencyKey,
  sanitizeScopes,
  sanitizeSearchTerm,
  type AgentGrant,
} from '../supabase/functions/mcp/core.ts'
import {
  ALL_SCOPES as UI_ALL_SCOPES,
  DEFAULT_SCOPES,
  toggleScope,
} from '../src/lib/mcp/scopes.ts'
import { mcpStrings } from '../src/lib/mcp/i18n.ts'

const USER = '11111111-1111-4111-8111-111111111111'
const OTHER = '22222222-2222-4222-8222-222222222222'
const CLIENT = '33333333-3333-4333-8333-333333333333'

function grant(overrides: Partial<AgentGrant> = {}): AgentGrant {
  return {
    user_id: USER,
    client_id: CLIENT,
    scopes: ['tasks:read', 'notes:read'],
    revoked_at: null,
    expires_at: null,
    ...overrides,
  }
}

function expectCode(fn: () => unknown, code: string) {
  assert.throws(fn, (err: unknown) => err instanceof McpToolError && err.code === code)
}

// --- auth / grant denial ---------------------------------------------------

test('auth denial: missing, revoked, expired, wrong user/client grants are denied', () => {
  expectCode(() => authorizeTool(null, USER, CLIENT, 'list_tasks'), 'grant_denied')
  expectCode(
    () => authorizeTool(grant({ revoked_at: '2026-12-10T00:00:00Z' }), USER, CLIENT, 'list_tasks'),
    'grant_denied',
  )
  expectCode(
    () => authorizeTool(grant({ expires_at: '2020-01-01T00:00:00Z' }), USER, CLIENT, 'list_tasks'),
    'grant_denied',
  )
  expectCode(() => authorizeTool(grant(), OTHER, CLIENT, 'list_tasks'), 'grant_denied')
  expectCode(() => authorizeTool(grant(), USER, 'other-client', 'list_tasks'), 'grant_denied')
  assert.equal(checkGrant(null, USER, CLIENT).ok, false)
})

test('scope denial: read grant cannot write; write implies read only in-domain', () => {
  expectCode(() => authorizeTool(grant(), USER, CLIENT, 'create_task'), 'scope_denied')
  expectCode(() => authorizeTool(grant(), USER, CLIENT, 'list_finance_transactions'), 'scope_denied')
  const writer = grant({ scopes: ['tasks:write'] })
  assert.equal(authorizeTool(writer, USER, CLIENT, 'list_tasks').meta.name, 'list_tasks')
  assert.equal(hasScope(['tasks:write'], 'tasks:read'), true)
  assert.equal(hasScope(['tasks:read'], 'tasks:write'), false)
  assert.equal(hasScope(['tasks:write'], 'notes:read'), false)
})

test('whoami/snapshot/search need a grant but no domain scope', () => {
  const empty = grant({ scopes: [] })
  assert.equal(authorizeTool(empty, USER, CLIENT, 'whoami').scopes.length, 0)
  assert.equal(authorizeTool(empty, USER, CLIENT, 'search_kairo').scopes.length, 0)
  expectCode(() => authorizeTool(null, USER, CLIENT, 'whoami'), 'grant_denied')
})

test('unknown tools and forbidden capabilities are not in the registry', () => {
  expectCode(() => authorizeTool(grant(), USER, CLIENT, 'run_sql'), 'invalid_input')
  const names = TOOL_REGISTRY.map((t) => t.name)
  for (const forbidden of ['delete_account', 'send_message', 'hard_delete', 'reset_password']) {
    assert.equal(names.includes(forbidden), false)
  }
  assert.equal(new Set(names).size, names.length, 'tool names unique')
  for (const required of [
    'whoami', 'get_today_snapshot', 'search_kairo', 'list_tasks', 'create_task',
    'complete_task', 'reschedule_task', 'delete_task', 'capture_inbox_item',
    'process_inbox_item', 'append_note', 'create_agenda_block', 'log_habit',
    'upsert_daily_record', 'create_finance_transaction', 'update_book_progress',
    'create_project',
  ]) {
    assert.ok(names.includes(required), `missing tool ${required}`)
  }
  const del = TOOL_REGISTRY.find((t) => t.name === 'delete_task')
  assert.equal(del?.destructive, true)
})

// --- cross-user / PIN guards ------------------------------------------------

test('cross-user guard: rows owned by someone else look not-found', () => {
  expectCode(() => assertOwned({ user_id: OTHER }, USER, 'Task'), 'not_found')
  expectCode(() => assertOwned(null, USER, 'Task'), 'not_found')
  assert.doesNotThrow(() => assertOwned({ user_id: USER }, USER, 'Task'))
})

test('PIN-locked notes are excluded', () => {
  assert.equal(isPinLocked({ pin_hash: 'abc' }), true)
  assert.equal(isPinLocked({ pin_hash: null }), false)
  expectCode(() => assertNoteAccessible({ pin_locked: true }), 'pin_locked')
  assert.doesNotThrow(() => assertNoteAccessible({ pin_locked: false }))
})

// --- optimistic concurrency --------------------------------------------------

test('optimistic concurrency: expected_updated_at required and must match', () => {
  const row = { updated_at: '2026-12-10T10:00:00.000Z' }
  assert.doesNotThrow(() => assertExpectedUpdatedAt(row, '2026-12-10T10:00:00Z', 'Task'))
  expectCode(() => assertExpectedUpdatedAt(row, undefined, 'Task'), 'invalid_input')
  expectCode(() => assertExpectedUpdatedAt(row, '2026-12-10T09:00:00Z', 'Task'), 'conflict')
})

// --- idempotency --------------------------------------------------------------

test('idempotency: canonical hash is order-insensitive, payload-sensitive', async () => {
  const a = await idempotencyHash('create_task', { title: 'x', date: '2026-12-10' })
  const b = await idempotencyHash('create_task', { date: '2026-12-10', title: 'x' })
  const c = await idempotencyHash('create_task', { title: 'y', date: '2026-12-10' })
  const d = await idempotencyHash('create_note', { title: 'x', date: '2026-12-10' })
  assert.equal(a, b)
  assert.notEqual(a, c)
  assert.notEqual(a, d)
  assert.equal(a.length, 64)
  assert.equal(canonicalJson({ b: 1, a: [2, undefined] }), '{"a":[2,null],"b":1}')
})

test('idempotency decision: proceed / replay / conflict', () => {
  assert.deepEqual(decideIdempotency(null, 'h1'), { action: 'proceed' })
  assert.deepEqual(decideIdempotency({ request_hash: 'h1', response: { id: 1 } }, 'h1'), {
    action: 'replay',
    response: { id: 1 },
  })
  assert.deepEqual(decideIdempotency({ request_hash: 'h1', response: {} }, 'h2'), {
    action: 'conflict',
  })
  expectCode(() => requireIdempotencyKey('short'), 'invalid_input')
  assert.equal(requireIdempotencyKey('12345678'), '12345678')
})

// --- validation / pagination / rate limit / audit ------------------------------

test('pagination is clamped; search terms are sanitized', () => {
  assert.deepEqual(clampPagination({ limit: 500, offset: -3 }), { limit: 50, offset: 0 })
  assert.deepEqual(clampPagination({}), { limit: 20, offset: 0 })
  assert.equal(sanitizeSearchTerm('  hello, (world)%_ '), 'hello world')
  expectCode(() => sanitizeSearchTerm('%%%'), 'invalid_input')
})

test('rate limits: writes stricter than reads', () => {
  assert.ok(rateLimitFor('write').limit < rateLimitFor('read').limit)
  assert.equal(isRateLimited(31, 30), true)
  assert.equal(isRateLimited(30, 30), false)
})

test('audit summary keeps field names/ids, never content or amounts', () => {
  const summary = auditSummary({
    id: 'abc',
    title: 'secret title',
    content: 'secret body',
    amount: 1234,
    date: '2026-12-10',
    pin_hash: 'pin-hash-value',
  })
  const serialized = JSON.stringify(summary)
  assert.ok(!serialized.includes('secret'))
  assert.ok(!serialized.includes('1234'))
  assert.ok(!serialized.includes('pin-hash-value'))
  assert.deepEqual(summary.fields, ['amount', 'content', 'date', 'id', 'pin_hash', 'title'])
  assert.equal(summary.id, 'abc')
})

test('error mapping never leaks internals', () => {
  assert.deepEqual(mapError(new Error('relation "x" does not exist; token=abc')), {
    code: 'internal',
    message: 'Internal error. The request was not applied.',
  })
  assert.equal(mapError(new McpToolError('not_found', 'Task not found.')).code, 'not_found')
})

test('scope sanitization drops unknown scopes', () => {
  assert.deepEqual(sanitizeScopes(['tasks:read', 'admin:all', 'tasks:read', 42]), ['tasks:read'])
  assert.equal(ALL_SCOPES.length, 18)
})

// --- frontend mirror ------------------------------------------------------------

test('UI scope mirror matches server scopes; defaults are read-only', () => {
  assert.deepEqual(UI_ALL_SCOPES, ALL_SCOPES)
  assert.ok(DEFAULT_SCOPES.every((s) => s.endsWith(':read')))
  // enabling write enables read; disabling read disables write
  assert.deepEqual(toggleScope([], 'tasks:write'), ['tasks:read', 'tasks:write'])
  assert.deepEqual(toggleScope(['tasks:read', 'tasks:write'], 'tasks:read'), [])
})

test('en/fr strings are complete and French is actually French', () => {
  const en = mcpStrings('en')
  const fr = mcpStrings('fr')
  assert.deepEqual(Object.keys(fr).sort(), Object.keys(en).sort())
  assert.deepEqual(Object.keys(fr.domains).sort(), Object.keys(en.domains).sort())
  assert.notEqual(fr.approve, en.approve)
  assert.ok(fr.consentIntro('Claude').includes('Claude'))
})
