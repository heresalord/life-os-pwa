import type { LifeOSDatabase } from '../db'
import { enqueueOutboxItem } from './sync'

export async function carryOverTasks(
  db: LifeOSDatabase,
  userId: string,
  fromDate: string,
  toDate: string
) {
  const localTasks = await db.tasks
    .where('date')
    .equals(fromDate)
    .filter(
      t =>
        !t.completed &&
        !t.skipped &&
        t.user_id === userId &&
        !(t as { deleted_at?: string | null }).deleted_at
    )
    .toArray()

  if (localTasks.length === 0) return 0

  const existingToTasks = await db.tasks.where('date').equals(toDate).toArray()
  const now = new Date().toISOString()

  let carriedCount = 0

  await db.transaction('rw', [db.tasks, db.outbox], async () => {
    for (const task of localTasks) {
      const alreadyCarried = existingToTasks.some(
        t =>
          t.title === task.title &&
          (t.carried_from === task.date || t.carried_from === task.carried_from)
      )
      if (alreadyCarried) continue

      const newTask = {
        ...task,
        id: crypto.randomUUID(),
        user_id: userId,
        date: toDate,
        completed: false,
        skipped: false,
        completed_at: null,
        skipped_at: null,
        carried_from: task.carried_from || task.date,
        created_at: now,
        updated_at: now,
      }

      await db.tasks.add(newTask as Parameters<LifeOSDatabase['tasks']['add']>[0])
      await enqueueOutboxItem(
        db,
        'tasks',
        'insert',
        newTask.id,
        newTask as unknown as Record<string, unknown>,
        null
      )
      carriedCount++
    }
  })

  return carriedCount
}
