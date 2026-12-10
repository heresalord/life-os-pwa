import type { RecurringTask } from '../types/models'
import { insertRowIfAbsent, selectRows } from './online'
import { deterministicRecurringTaskId, shouldRecurOn } from './domainHelpers'

export { deterministicRecurringTaskId }

/** Pure schedule check (see domainHelpers.shouldRecurOn for semantics). */
export function shouldRunOn(template: RecurringTask, dateStr: string): boolean {
  return shouldRecurOn(template, dateStr)
}

/**
 * Seed today's recurring-task occurrences directly in Supabase.
 *
 * Insert-if-absent on the deterministic occurrence ID: an existing row —
 * completed, skipped, edited, or soft-deleted by the user deleting that
 * occurrence — is never overwritten or resurrected, and an unrelated
 * same-title task never blocks seeding. Returns how many were created.
 */
export async function seedRecurringTasks(
  userId: string,
  date: string
): Promise<number> {
  const templates = (
    await selectRows<RecurringTask>('recurring_tasks', userId)
  ).filter(t => t.active)

  let seeded = 0
  for (const template of templates) {
    if (!shouldRunOn(template, date)) continue
    const deterministicId = await deterministicRecurringTaskId(template.id, date)
    const now = new Date().toISOString()
    const { inserted } = await insertRowIfAbsent('tasks', {
      id: deterministicId,
      user_id: userId,
      date,
      title: template.title,
      completed: false,
      skipped: false,
      priority: template.priority,
      completed_at: null,
      skipped_at: null,
      carried_from: null,
      from_inbox_id: null,
      due_date: null,
      description: null,
      tags: [],
      subtasks: [],
      kanban_status: 'todo',
      project_id: null,
      time_block_start: null,
      time_block_end: null,
      deleted_at: null,
      created_at: now,
      updated_at: now,
    })
    if (inserted) seeded++
  }
  return seeded
}
