import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

import {
  buildEmail,
  escapeHtml,
  isAuthorizedRequest as emailAuthorized,
  resolveActionUrl,
  sanitizeSubject,
  validateEmailRequest,
} from '../supabase/functions/send-email/security.ts'
import {
  safePushUrl,
  validatePushRequest,
} from '../supabase/functions/send-push/security.ts'
import {
  reminderCopy,
} from '../supabase/functions/send-notifications/security.ts'
import {
  validateNewPassword,
  validateRecoveryRequest,
} from '../supabase/functions/recover-account/security.ts'
import {
  isValidShareCode,
  isValidShareEmail,
  normalizeShareCode,
} from '../src/lib/share.ts'
import {
  flattenRowForCsv,
  neutralizeCsvCell,
  validateImportPayload,
} from '../src/lib/exportUtils.ts'
import { safeInternalUrl } from '../src/lib/pushNotifications.ts'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const read = (path: string) => readFileSync(join(root, path), 'utf8')

// --- Email escaping / URL allowlist / auth --------------------------------

test('email HTML escaping neutralizes markup in variables', () => {
  const { html, subject } = buildEmail(
    'share.invited',
    'en',
    {
      sender_name: '<script>alert(1)</script>',
      item_type: 'project',
      action_url: '/projects',
    },
    'https://kairoapp.com'
  )
  assert.ok(!html.includes('<script>alert(1)</script>'))
  assert.ok(html.includes('&lt;script&gt;'))
  assert.ok(!subject.includes('\n'))
  assert.equal(escapeHtml(`a&<>"'`), 'a&amp;&lt;&gt;&quot;&#39;')
})

test('email subject strips CRLF header injection', () => {
  assert.equal(sanitizeSubject('Hi\r\nBcc: victim@example.com'), 'Hi Bcc: victim@example.com')
  const { subject } = buildEmail(
    'friend.request_received',
    'en',
    { sender_name: 'Eve\r\nBcc: x@y.z', action_url: '/friends' },
    'https://kairoapp.com'
  )
  assert.ok(!/[\r\n]/.test(subject))
})

test('email action URL cannot leave the app origin or allowlist', () => {
  const app = 'https://kairoapp.com'
  assert.equal(resolveActionUrl(app, '/projects/123?tab=tasks'), `${app}/projects/123?tab=tasks`)
  assert.equal(resolveActionUrl(app, 'https://evil.example/phish'), app)
  assert.equal(resolveActionUrl(app, '//evil.example/phish'), app)
  assert.equal(resolveActionUrl(app, '/admin/delete'), app)
  assert.equal(resolveActionUrl(app, 'javascript:alert(1)'), app)
  assert.equal(resolveActionUrl(app, 'https://kairoapp.com/friends'), `${app}/friends`)
  // Attribute breakout attempt falls back to root.
  assert.equal(resolveActionUrl(app, '/projects" onclick="alert(1)'), app)
})

test('email request validation drops unknown variables and rejects bad input', () => {
  const ok = validateEmailRequest({
    to: 'User@Example.com',
    event_type: 'share.invited',
    locale: 'fr-FR',
    variables: {
      sender_name: 'Rock',
      app_url: 'https://evil.example',
      nested: { evil: true },
      percent: 250,
    },
  })
  assert.equal(ok.ok, true)
  if (ok.ok) {
    assert.equal(ok.value.to, 'user@example.com')
    assert.equal(ok.value.locale, 'fr')
    assert.equal(ok.value.variables.app_url, undefined)
    assert.equal(ok.value.variables.nested, undefined)
  }
  assert.equal(
    validateEmailRequest({ to: 'not-an-email', event_type: 'share.invited' }).ok,
    false
  )
  assert.equal(
    validateEmailRequest({ to: 'a@b.co', event_type: 'arbitrary.template' }).ok,
    false
  )
})

test('email auth fails closed and prefers the internal secret', () => {
  const headers = (map: Record<string, string>) => (name: string) =>
    map[name.toLowerCase()] ?? null
  // Nothing configured -> reject everything.
  assert.equal(emailAuthorized(headers({ authorization: 'Bearer anything' }), '', ''), false)
  // Internal secret configured -> service bearer no longer accepted.
  assert.equal(
    emailAuthorized(headers({ authorization: 'Bearer svc' }), 'internal', 'svc'),
    false
  )
  assert.equal(
    emailAuthorized(headers({ 'x-kairo-internal-secret': 'internal' }), 'internal', 'svc'),
    true
  )
  assert.equal(
    emailAuthorized(headers({ 'x-kairo-internal-secret': 'wrong' }), 'internal', 'svc'),
    false
  )
  // Legacy transition: exact service bearer only.
  assert.equal(emailAuthorized(headers({ authorization: 'Bearer svc' }), '', 'svc'), true)
  assert.equal(emailAuthorized(headers({ authorization: 'Bearer other' }), '', 'svc'), false)
})

test('email templates localize to French', () => {
  const { subject, html, text } = buildEmail(
    'share.invited',
    'fr',
    { sender_name: 'Rock', item_type: 'task', action_url: '/profile' },
    'https://kairoapp.com'
  )
  assert.match(subject, /vous a invité/)
  assert.match(html, /lang="fr"/)
  assert.match(text, /tâche/)
  const budget = buildEmail(
    'finance.budget_warning',
    'fr',
    { percent: '250', current_spend: '90', daily_budget: '100', action_url: '/finance' },
    'https://kairoapp.com'
  )
  assert.match(budget.subject, /100 %/)
})

// --- Push ------------------------------------------------------------------

test('push URL allowlist rejects external and protocol-relative URLs', () => {
  assert.equal(safePushUrl('/messages/abc'), '/messages/abc')
  assert.equal(safePushUrl('https://evil.example'), '/')
  assert.equal(safePushUrl('//evil.example'), '/')
  assert.equal(safePushUrl('/settings'), '/settings')
  assert.equal(safeInternalUrl('/goals'), '/goals')
  assert.equal(safeInternalUrl('https://evil.example/goals'), '/')
})

test('push request validation caps targets and sanitizes fields', () => {
  const id = '123e4567-e89b-12d3-a456-426614174000'
  const ok = validatePushRequest({
    user_ids: [id, id],
    title: 'Hi',
    body: 'There',
    action_url: 'https://evil.example',
  })
  assert.equal(ok.ok, true)
  if (ok.ok) {
    assert.deepEqual(ok.value.userIds, [id])
    assert.equal(ok.value.url, '/')
  }
  assert.equal(validatePushRequest({ user_ids: ['not-a-uuid'] }).ok, false)
  assert.equal(validatePushRequest({}).ok, false)
  assert.equal(
    validatePushRequest({ user_ids: Array.from({ length: 501 }, () => id) }).ok,
    false
  )
})

test('reminder copy localizes', () => {
  assert.match(reminderCopy('morning', 'fr').title, /Bonjour/)
  assert.match(reminderCopy('tasks_today', 'en', { count: 3 }).body, /3/)
})

// --- Recovery --------------------------------------------------------------

test('recovery validation enforces phrase shape and password policy', () => {
  const phrase = Array.from({ length: 12 }, () => 'alpha').join(' ')
  assert.equal(
    validateRecoveryRequest({
      email: 'a@b.co',
      phrase,
      new_password: 'correct horse battery',
    }).ok,
    true
  )
  assert.equal(
    validateRecoveryRequest({ email: 'a@b.co', phrase: 'too short', new_password: 'correct horse battery' }).ok,
    false
  )
  assert.equal(validateNewPassword('short', 'a@b.co').ok, false)
  assert.equal(validateNewPassword('alice-password-123', 'alice@example.com').ok, false)
  assert.equal(validateNewPassword('correct horse battery', 'alice@example.com').ok, true)
})

// --- Sharing ---------------------------------------------------------------

test('share code format validation', () => {
  assert.equal(isValidShareCode(`SHARE-${'A1'.repeat(24)}`), true)
  assert.equal(isValidShareCode('share-abc123'), true) // legacy pending codes
  assert.equal(isValidShareCode('SHARE-'), false)
  assert.equal(isValidShareCode('not a code!!'), false)
  assert.equal(normalizeShareCode(' share-ab12 '), 'SHARE-AB12')
  assert.equal(isValidShareEmail('a@b.co'), true)
  assert.equal(isValidShareEmail('a@b'), false)
})

test('share client has no direct-table write fallback', () => {
  const source = read('src/lib/share.ts')
  assert.ok(!/from\('shared_items'\)\s*\.\s*(insert|update|delete)/.test(source))
  assert.match(source, /rpc\('create_share_code'/)
  assert.match(source, /rpc\('redeem_share_code'/)
  assert.match(source, /rpc\('revoke_share_code'/)
})

// --- Import / export --------------------------------------------------------

test('CSV formula injection is neutralized', () => {
  assert.equal(neutralizeCsvCell('=2+5'), "'=2+5")
  assert.equal(neutralizeCsvCell('+cmd'), "'+cmd")
  assert.equal(neutralizeCsvCell('-cmd'), "'-cmd")
  assert.equal(neutralizeCsvCell('@SUM(A1)'), "'@SUM(A1)")
  assert.equal(neutralizeCsvCell('  =HYPERLINK("x")'), "'  =HYPERLINK(\"x\")")
  assert.equal(neutralizeCsvCell('normal text'), 'normal text')
  assert.equal(neutralizeCsvCell(-42), -42)
  const flat = flattenRowForCsv({
    title: '=evil',
    pin_hash: 'secret-hash',
    tags: ['a'],
  })
  assert.equal(flat.title, "'=evil")
  assert.equal('pin_hash' in flat, false)
  assert.equal(flat.tags, '["a"]')
})

test('import validation strips sensitive keys and forces ownership', () => {
  const userId = '123e4567-e89b-12d3-a456-426614174000'
  const validated = validateImportPayload(
    {
      schema_version: 2,
      data: {
        notes: [
          {
            id: 'not-a-uuid',
            user_id: 'someone-else',
            title: 'Hi',
            pin_hash: 'hash',
            __proto__: { polluted: true },
          },
        ],
        messages: [{ id: 'x', body: 'forged' }],
        conversations: [{ id: 'y' }],
        tasks: [{ id: userId, project_id: 'not-a-uuid', title: 'T' }],
      },
    },
    userId
  )
  const note = validated.tables.notes[0]
  assert.equal(note.user_id, userId)
  assert.notEqual(note.id, 'not-a-uuid')
  assert.equal('pin_hash' in note, false)
  assert.equal(validated.tables.tasks[0].project_id, null)
  assert.deepEqual(validated.skippedTables.sort(), ['conversations', 'messages'])
  assert.equal(({} as Record<string, unknown>).polluted, undefined)
})

test('import validation rejects oversized and malformed payloads', () => {
  const userId = '123e4567-e89b-12d3-a456-426614174000'
  assert.throws(() => validateImportPayload(null, userId))
  assert.throws(() =>
    validateImportPayload(
      { data: { notes: Array.from({ length: 10_001 }, () => ({ title: 'x' })) }, schema_version: 2 },
      userId
    )
  )
  assert.throws(() =>
    validateImportPayload({ schema_version: 2, data: { notes: ['nope'] } }, userId)
  )
})

// --- Static SQL / workflow assertions ---------------------------------------

test('migration revokes internal RPCs and hashes share codes', () => {
  const sql = read('supabase/migrations/20261210_security_hardening.sql')
  for (const needle of [
    'code_hash',
    'kairo_share_code_hash',
    'create or replace function public.create_share_code',
    'create or replace function public.redeem_share_code',
    'create or replace function public.revoke_share_code',
    'revoke all on function %s from public, anon',
    'set search_path = public, pg_temp',
    'Message id already used',
    'kairo_is_valid_message_attachment',
    'least(greatest(coalesce(p_limit, 50), 1), 100)',
    'kairo_assert_parent_ownership',
    'kairo_guard_profile_fields',
    'transfer_between_wallets',
    'upsert_daily_record',
    'upsert_habit_log',
    'recovery_attempt_gate',
    'claim_recovery_key',
    'x-kairo-internal-secret',
    "grant select (\n  id, shared_by",
  ]) {
    assert.ok(sql.includes(needle), `migration missing: ${needle}`)
  }
  // notify() must not be in the authenticated allowlist.
  const allowlist = sql.slice(sql.indexOf('v_client_rpcs'))
  assert.ok(!allowlist.slice(0, allowlist.indexOf('];')).includes("'notify'"))
  assert.ok(!allowlist.slice(0, allowlist.indexOf('];')).includes("'dispatch_email'"))
  assert.ok(!allowlist.slice(0, allowlist.indexOf('];')).includes("'get_user_email'"))
})

test('push code never logs or returns tokens', () => {
  for (const path of [
    'supabase/functions/send-push/index.ts',
    'src/hooks/useCapacitorPush.ts',
    'src/lib/pushNotifications.ts',
  ]) {
    const source = read(path)
    assert.ok(
      !/console\.(log|warn|error)\([^)]*(token\.value|sub\.endpoint|\$\{[^}]*token)/i.test(source),
      `${path} logs a token`
    )
  }
  const sendPush = read('supabase/functions/send-push/index.ts')
  assert.ok(!/token:\s*(sub\.endpoint|tok\.token)/.test(sendPush))
  assert.match(sendPush, /action_url: url/)
})

test('workflows are least-privilege, pinned, and secret-free', () => {
  for (const path of [
    '.github/workflows/build-apk.yml',
    '.github/workflows/security.yml',
  ]) {
    const source = read(path)
    assert.match(source, /^permissions:\n {2}contents: read/m)
    const uses = source.match(/^\s*-?\s*uses:\s*\S+/gm) ?? []
    assert.ok(uses.length > 0)
    for (const line of uses) {
      assert.match(line.trim(), /@[0-9a-f]{40}$/, `${path} unpinned: ${line}`)
    }
  }
  const build = read('.github/workflows/build-apk.yml')
  assert.match(build, /secrets\.ANDROID_KEYSTORE_BASE64/)
  assert.match(build, /vars\.VITE_SUPABASE_URL/)
  assert.ok(!build.includes('lifeos.keystore.b64'))
  assert.ok(!/storePassword=[^$\s%]/.test(build.replace(/storePassword=%s/g, '')))
})
