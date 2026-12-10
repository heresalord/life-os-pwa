import test from 'node:test'
import assert from 'node:assert/strict'

// Production code under test — these import the real modules, not copies.
// Online-first: pure domain helpers only; there is no outbox/sync engine.
import {
  calculateHabitStreak,
  shouldRecurOn,
  planCarryOver,
  doesAgendaRecurOn,
  validateAgendaBlockInput,
  validateTransactionInput,
  walletDelta,
  deriveWalletBalance,
  deterministicDailyRecordId,
  deterministicHabitLogId,
  deterministicCarryOverId,
  deterministicTransferLegId,
  addCalendarDays,
  diffCalendarDays,
  isValidTimeZone,
} from '../src/lib/domainHelpers.ts'
import { getUserLocalDate, msUntilMidnight, resolveTimeZone } from '../src/lib/dateUtils.ts'

// ── Deterministic natural-key IDs ────────────────────────────────────────────

test('natural-key IDs are deterministic and scoped', async () => {
  const [a, b, c] = await Promise.all([
    deterministicDailyRecordId('user-1', '2026-12-10'),
    deterministicDailyRecordId('user-1', '2026-12-10'),
    deterministicDailyRecordId('user-2', '2026-12-10'),
  ])
  assert.equal(a, b)
  assert.notEqual(a, c)
  assert.match(a, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)

  assert.equal(
    await deterministicHabitLogId('goal-1', '2026-12-10'),
    await deterministicHabitLogId('goal-1', '2026-12-10')
  )
  assert.notEqual(
    await deterministicCarryOverId('u', 'task-1', '2026-12-10'),
    await deterministicCarryOverId('u', 'task-1', '2026-12-11')
  )
  assert.notEqual(
    await deterministicTransferLegId('tx-1', 'out'),
    await deterministicTransferLegId('tx-1', 'in')
  )
})

// ── Habit streaks ────────────────────────────────────────────────────────────

test('streak derives from logs: missed scheduled day breaks, today pending does not', () => {
  const logs = [
    { date: '2026-12-07', value: 1 },
    { date: '2026-12-08', value: 1 },
    { date: '2026-12-09', value: 1 },
  ]
  assert.deepEqual(calculateHabitStreak(logs, { frequency: 'daily', days: [] }, '2026-12-10'), {
    streak: 3,
    lastCheckin: '2026-12-09',
  })
  // Gap on 2026-12-08 breaks it.
  assert.equal(
    calculateHabitStreak(
      logs.filter(l => l.date !== '2026-12-08'),
      { frequency: 'daily', days: [] },
      '2026-12-10'
    ).streak,
    1
  )
})

test('unscheduled check-ins neither inflate nor break the streak', () => {
  // Mon/Wed/Fri habit. 2026-12-07 Mon, 09 Wed, 10 Thu (unscheduled), 11 Fri.
  const schedule = { frequency: 'weekly', days: [1, 3, 5] }
  const logs = [
    { date: '2026-12-07', value: 1 },
    { date: '2026-12-09', value: 1 },
    { date: '2026-12-10', value: 1 }, // unscheduled Thursday
  ]
  const result = calculateHabitStreak(logs, schedule, '2026-12-11')
  assert.equal(result.streak, 2)
  assert.equal(result.lastCheckin, '2026-12-10') // factual last check-in
})

test('streak ignores future logs, tombstones, and zero values', () => {
  const logs = [
    { date: '2026-12-09', value: 1 },
    { date: '2026-12-10', value: 0 },
    { date: '2026-12-11', value: 1 },
    { date: '2026-12-08', value: 1, deleted_at: '2026-12-09T00:00:00Z' },
  ]
  assert.deepEqual(calculateHabitStreak(logs, null, '2026-12-10'), {
    streak: 1,
    lastCheckin: '2026-12-09',
  })
  assert.deepEqual(calculateHabitStreak([], null, '2026-12-10'), {
    streak: 0,
    lastCheckin: null,
  })
})

// ── Recurring tasks ──────────────────────────────────────────────────────────

test('monthly recurrence clamps 31st anchors to short months', () => {
  const template = { repeat: 'monthly', day_of_month: 31 }
  assert.equal(shouldRecurOn(template, '2026-01-31'), true)
  assert.equal(shouldRecurOn(template, '2026-02-28'), true) // clamped, not skipped
  assert.equal(shouldRecurOn(template, '2026-02-27'), false)
  assert.equal(shouldRecurOn({ repeat: 'monthly', day_of_month: -1 }, '2026-02-28'), true)
})

test('weekly/monthly-ordinal recurrence and invalid dates', () => {
  // 2026-12-07 is a Monday.
  assert.equal(shouldRecurOn({ repeat: 'weekly', days: [1, 3] }, '2026-12-07'), true)
  assert.equal(shouldRecurOn({ repeat: 'weekly', days: [1, 3] }, '2026-12-08'), false)
  assert.equal(
    shouldRecurOn({ repeat: 'monthly_ordinal', ordinal: 1, weekday: 1 }, '2026-12-07'),
    true
  )
  assert.equal(
    shouldRecurOn({ repeat: 'monthly_ordinal', ordinal: -1, weekday: 5 }, '2026-12-25'),
    true
  )
  assert.equal(shouldRecurOn({ repeat: 'daily' }, '2026-13-40'), false)
  assert.equal(shouldRecurOn({ repeat: 'weekdays' }, '2026-12-12'), false) // Saturday
})

// ── Carry-over ───────────────────────────────────────────────────────────────

test('carry-over plan: multi-day, deduped by origin, resolved copies excluded', () => {
  const tasks = [
    { id: 'a1', date: '2026-12-07', title: 'Write report', carried_from: null },
    { id: 'a2', date: '2026-12-08', title: 'Write report', carried_from: '2026-12-07' },
    { id: 'b1', date: '2026-12-07', title: 'Call bank', carried_from: null },
    { id: 'b2', date: '2026-12-08', title: 'Call bank', carried_from: '2026-12-07', completed: true },
    { id: 'c1', date: '2026-12-09', title: 'Write report', carried_from: null }, // unrelated same title
    { id: 'd1', date: '2026-12-09', title: 'Deleted', deleted_at: '2026-12-09T00:00:00Z' },
    { id: 'e1', date: '2026-12-10', title: 'Already here', carried_from: '2026-12-09' },
    { id: 'e0', date: '2026-12-09', title: 'Already here', carried_from: null },
  ]
  const plan = planCarryOver(tasks, '2026-12-10')
  assert.deepEqual(plan.map(t => t.id).sort(), ['a2', 'c1'])
})

// ── Agenda recurrence + validation ───────────────────────────────────────────

test('agenda recurrence: anchor matching, exceptions, end date', () => {
  const block = {
    date: '2026-12-08', // Tuesday anchor
    recurrence: { type: 'weekly', days: [1, 3], exceptions: ['2026-12-14'] },
  }
  assert.equal(doesAgendaRecurOn(block, '2026-12-08'), false) // anchor does not match
  assert.equal(doesAgendaRecurOn(block, '2026-12-09'), true) // Wednesday
  assert.equal(doesAgendaRecurOn(block, '2026-12-14'), false) // exception (Monday)
  assert.equal(doesAgendaRecurOn(block, '2026-12-07'), false) // before anchor

  const bounded = { date: '2026-12-01', recurrence: { type: 'daily', end_date: '2026-12-05' } }
  assert.equal(doesAgendaRecurOn(bounded, '2026-12-05'), true)
  assert.equal(doesAgendaRecurOn(bounded, '2026-12-06'), false)

  const monthly = { date: '2026-01-31', recurrence: { type: 'monthly' } }
  assert.equal(doesAgendaRecurOn(monthly, '2026-02-28'), true)
})

test('agenda validation surfaces invalid times and end dates', () => {
  assert.equal(
    validateAgendaBlockInput({ date: '2026-12-10', start_time: '09:00', end_time: '10:00' }),
    null
  )
  assert.match(
    validateAgendaBlockInput({ date: '2026-12-10', start_time: '10:00', end_time: '09:00' }) ?? '',
    /after start/
  )
  assert.match(
    validateAgendaBlockInput({ date: '2026-12-10', start_time: '25:00', end_time: '26:00' }) ?? '',
    /Invalid start/
  )
  assert.match(
    validateAgendaBlockInput({
      date: '2026-12-10',
      start_time: '09:00',
      end_time: '10:00',
      recurrence: { type: 'daily', end_date: '2026-12-01' },
    }) ?? '',
    /end date/
  )
  assert.equal(
    validateAgendaBlockInput({ date: '2026-12-10', all_day: true, start_time: null, end_time: null }),
    null
  )
})

// ── Finance ──────────────────────────────────────────────────────────────────

test('transaction validation: signed adjustments, positive magnitudes, fees', () => {
  assert.equal(validateTransactionInput({ type: 'adjustment', amount: -25 }), null)
  assert.match(validateTransactionInput({ type: 'adjustment', amount: 0 }) ?? '', /zero/)
  assert.match(validateTransactionInput({ type: 'expense', amount: -5 }) ?? '', /greater/)
  assert.match(validateTransactionInput({ type: 'income', amount: 10, fee: -1 }) ?? '', /Fee/)
  assert.match(validateTransactionInput({ type: 'expense', amount: NaN }) ?? '', /number/)
  assert.match(
    validateTransactionInput({ type: 'expense', amount: 5, category: '  ' }) ?? '',
    /Category/
  )
})

test('wallet delta and ledger-derived balance', () => {
  assert.equal(walletDelta('expense', 30), -30)
  assert.equal(walletDelta('income', 30), 30)
  assert.equal(walletDelta('adjustment', -12), -12)
  assert.equal(walletDelta('expense', 30, 'remove'), 30)
  assert.equal(
    deriveWalletBalance(100, [
      { type: 'income', amount: 50 },
      { type: 'expense', amount: 30 },
      { type: 'adjustment', amount: -5 },
      { type: 'expense', amount: 999, deleted_at: '2026-12-10T00:00:00Z' },
    ]),
    115
  )
})

// ── Calendar dates / timezones ───────────────────────────────────────────────

test('calendar-date arithmetic is timezone-independent', () => {
  assert.equal(addCalendarDays('2026-12-31', 1), '2027-01-01')
  assert.equal(addCalendarDays('2026-03-01', -1), '2026-02-28')
  assert.equal(diffCalendarDays('2026-12-10', '2026-12-01'), 9)
})

test('timezone validation and local-date resolution', () => {
  assert.equal(isValidTimeZone('Africa/Lome'), true)
  assert.equal(isValidTimeZone('Not/AZone'), false)
  assert.equal(isValidTimeZone(''), false)
  assert.equal(resolveTimeZone('Europe/Paris'), 'Europe/Paris')
  assert.notEqual(resolveTimeZone('bogus'), 'bogus')
  // 2026-12-10T23:30Z is already Dec 11 in Tokyo, still Dec 10 in Lomé.
  const instant = new Date('2026-12-10T23:30:00Z')
  assert.equal(getUserLocalDate('Asia/Tokyo', instant), '2026-12-11')
  assert.equal(getUserLocalDate('Africa/Lome', instant), '2026-12-10')
  assert.ok(msUntilMidnight('UTC', new Date('2026-12-10T12:00:00Z')) > 0)
})
