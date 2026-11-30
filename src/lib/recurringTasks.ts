import type { LifeOSDatabase, RecurringTask } from '../db'
import { enqueueOutboxItem } from './sync'
import { deterministicRecurringTaskId } from './syncHelpers'

export { deterministicRecurringTaskId }

const SEEDED_PREFIX = 'lifeos-recurring-seeded:'

/**
 * Returns the ordinal occurrence of a given weekday in a month.
 * e.g. getNthWeekdayOfMonth(2026, 6, 1, 1) = first Monday of June 2026
 * Negative ordinal (-1) = last occurrence.
 */
function getNthWeekdayOfMonth(
  year: number,
  month: number,
  weekday: number,
  ordinal: number
): number | null {
  if (ordinal > 0) {
    let count = 0
    for (let day = 1; day <= 31; day++) {
      const d = new Date(year, month, day)
      if (d.getMonth() !== month) break
      if (d.getDay() === weekday) {
        count++
        if (count === ordinal) return day
      }
    }
  } else {
    // last occurrence
    for (let day = 31; day >= 1; day--) {
      const d = new Date(year, month, day)
      if (d.getMonth() !== month) continue
      if (d.getDay() === weekday) return day
    }
  }
  return null
}

function getLastDayOfMonth(year: number, month: number): number {
  return new Date(year, month + 1, 0).getDate()
}

export function shouldRunOn(template: RecurringTask, dateStr: string): boolean {
  const d = new Date(dateStr + 'T00:00:00')
  const dow = d.getDay() // 0=Sun…6=Sat
  const dom = d.getDate() // 1-31
  const month = d.getMonth() // 0-11
  const year = d.getFullYear()

  switch (template.repeat) {
    case 'daily':
      return true

    case 'weekdays':
      return dow >= 1 && dow <= 5

    case 'weekends':
      return dow === 0 || dow === 6

    case 'weekly': {
      // Support legacy single day_of_week and new multi-day `days` array
      const days = template.days?.length
        ? template.days
        : template.day_of_week !== undefined
          ? [template.day_of_week]
          : []
      return days.includes(dow)
    }

    case 'monthly': {
      const target = template.day_of_month ?? 1
      if (target === -1) return dom === getLastDayOfMonth(year, month)
      return dom === target
    }

    case 'monthly_ordinal': {
      if (template.ordinal === undefined || template.weekday === undefined) return false
      const targetDay = getNthWeekdayOfMonth(year, month, template.weekday, template.ordinal)
      return dom === targetDay
    }

    default:
      return false
  }
}

function readSeededIds(userId: string, date: string): Set<string> {
  try {
    const raw = localStorage.getItem(`${SEEDED_PREFIX}${userId}:${date}`)
    if (!raw) return new Set()
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? new Set(parsed) : new Set()
  } catch {
    return new Set()
  }
}

function writeSeededIds(userId: string, date: string, ids: Set<string>): void {
  try {
    // Prune older recurring-seeded keys for other dates to keep localStorage tidy
    const keepKey = `${SEEDED_PREFIX}${userId}:${date}`
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const k = localStorage.key(i)
      if (k && k.startsWith(`${SEEDED_PREFIX}${userId}:`) && k !== keepKey) {
        localStorage.removeItem(k)
      }
    }
    localStorage.setItem(keepKey, JSON.stringify(Array.from(ids)))
  } catch {
    // ignore storage errors
  }
}

export async function seedRecurringTasks(db: LifeOSDatabase, userId: string, date: string) {
  const templates = await db.recurring_tasks
    .where('user_id')
    .equals(userId)
    .filter(t => t.active && !(t as { deleted_at?: string | null }).deleted_at)
    .toArray()

  if (!templates.length) return

  const seededIds = readSeededIds(userId, date)
  const todayTasks = await db.tasks.where('date').equals(date).toArray()
  const existingIds = new Set(todayTasks.map(t => t.id))
  const existingTitles = new Set(todayTasks.map(t => t.title.toLowerCase()))

  let changed = false

  for (const template of templates) {
    if (!shouldRunOn(template, date)) continue
    if (seededIds.has(template.id)) continue

    const deterministicId = await deterministicRecurringTaskId(template.id, date)
    if (existingIds.has(deterministicId) || existingTitles.has(template.title.toLowerCase())) {
      seededIds.add(template.id)
      changed = true
      continue
    }

    const now = new Date().toISOString()
    const task = {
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
      created_at: now,
      updated_at: now,
    }

    await db.transaction('rw', [db.tasks, db.outbox], async () => {
      await db.tasks.put(task as unknown as Parameters<LifeOSDatabase['tasks']['put']>[0])
      await enqueueOutboxItem(
        db,
        'tasks',
        'insert',
        deterministicId,
        task as unknown as Record<string, unknown>,
        null
      )
    })

    seededIds.add(template.id)
    existingIds.add(deterministicId)
    existingTitles.add(template.title.toLowerCase())
    changed = true
  }

  if (changed) {
    writeSeededIds(userId, date, seededIds)
  }
}
