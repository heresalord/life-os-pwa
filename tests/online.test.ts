import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'

import { throwIfError, isMissingFunctionError } from '../src/lib/onlineErrors.ts'

test('throwIfError is a no-op without an error and throws with code/status', () => {
  assert.doesNotThrow(() => throwIfError(null))
  assert.doesNotThrow(() => throwIfError(undefined))
  assert.throws(
    () => throwIfError({ message: 'boom', code: '23505', status: 409 }),
    (err: Error & { code?: string; status?: number }) =>
      err.message === 'boom' && err.code === '23505' && err.status === 409,
  )
  assert.throws(() => throwIfError({}), /Request failed/)
})

test('isMissingFunctionError detects undeployed RPCs only', () => {
  assert.equal(isMissingFunctionError({ code: 'PGRST202' }), true)
  assert.equal(isMissingFunctionError({ code: '42883' }), true)
  assert.equal(
    isMissingFunctionError({ message: 'Could not find the function public.x' }),
    true,
  )
  assert.equal(isMissingFunctionError({ code: '23505', message: 'duplicate' }), false)
  assert.equal(isMissingFunctionError(null), false)
})

test('offline-first architecture stays removed', () => {
  for (const path of [
    'src/db/index.ts',
    'src/db/DbContext.tsx',
    'src/lib/sync.ts',
    'src/lib/syncHelpers.ts',
    'src/store/useSyncStore.ts',
    'src/components/SyncStatusDot.tsx',
    'src/hooks/useOnlineStatus.ts',
    'src/hooks/useHasSyncIssue.ts',
  ]) {
    assert.equal(existsSync(path), false, `${path} should not exist`)
  }
  const pkg = JSON.parse(readFileSync('package.json', 'utf8'))
  assert.equal(pkg.dependencies.dexie, undefined)
  assert.equal(pkg.dependencies['dexie-react-hooks'], undefined)
})

test('online-first wallet delta migration is present and locked down', () => {
  const sql = readFileSync('supabase/migrations/20261210_online_first.sql', 'utf8')
  assert.match(sql, /apply_wallet_delta/)
  assert.match(sql, /revoke execute .* from public, anon/i)
  assert.match(sql, /grant execute .* to authenticated/i)
})
