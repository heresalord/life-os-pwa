import { insertRowIfAbsent, selectRows } from './online'
import { deterministicCarryOverId, planCarryOver, isCalendarDate } from './domainHelpers'
import type { Task } from '../types/models'

export { planCarryOver }

/**
 * Carry incomplete tasks forward to `toDate`, directly in Supabase.
 *
 * Deterministic IDs (user + source task + target date) make concurrent
 * devices converge instead of duplicating, and insert-if-absent means an
 * existing copy — completed, skipped, or soft-deleted — is never
 * overwritten. Multi-day absence considers the whole intervening range,
 * deduped by origin (see planCarryOver).
 */
export async function carryOverTasks(
  userId: string,
  fromDate: string,
  toDate: string
): Promise<number> {
  if (!isCalendarDate(fromDate) || !isCalendarDate(toDate) || toDate <= fromDate) return 0

  const allTasks = await selectRows<Task>('tasks', userId, q =>
    q.gte('date', fromDate).lte('date', toDate),
    { includeDeleted: true },
  )
  const candidates = planCarryOver(allTasks, toDate)
  if (candidates.length === 0) return 0

  const now = new Date().toISOString()
  let carriedCount = 0

  for (const task of candidates) {
    const deterministicId = await deterministicCarryOverId(userId, task.id, toDate)
    const { inserted } = await insertRowIfAbsent('tasks', {
      ...task,
      id: deterministicId,
      user_id: userId,
      date: toDate,
      completed: false,
      skipped: false,
      completed_at: null,
      skipped_at: null,
      carried_from: task.carried_from || task.date,
      deleted_at: null,
      created_at: now,
      updated_at: now,
    } as unknown as Record<string, unknown>)
    if (inserted) carriedCount++
  }

  return carriedCount
}
