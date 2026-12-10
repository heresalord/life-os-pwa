import { selectRows, updateRow } from './online'
import type { DailyRecord, Task } from '../types/models'

export function calculateDayScore(
  tasks: { completed: boolean; skipped: boolean }[],
  mood: number | null,
  energy_am: number | null,
  energy_pm: number | null
): number {
  // 1. Task Completion Rate
  const activeTasks = tasks.filter(t => !t.skipped)
  const completedCount = activeTasks.filter(t => t.completed).length
  const taskPct = activeTasks.length > 0 ? (completedCount / activeTasks.length) * 100 : 100

  // 2. Mood (1-5) -> 0-100
  const moodScore = mood !== null && mood !== undefined ? (mood - 1) * 25 : 50

  // 3. Energy (1-5) -> 0-100
  let avgEnergy = 3
  if (energy_am !== null && energy_pm !== null) {
    avgEnergy = (energy_am + energy_pm) / 2
  } else if (energy_am !== null) {
    avgEnergy = energy_am
  } else if (energy_pm !== null) {
    avgEnergy = energy_pm
  }
  const energyScore = (avgEnergy - 1) * 25

  return Math.round((taskPct + moodScore + energyScore) / 3)
}

/**
 * Recompute and persist the day score after a task change. Best-effort:
 * the task mutation itself already succeeded online, so a score failure
 * is logged, not surfaced as a failed task action.
 */
export async function refreshDayScore(userId: string, date: string) {
  try {
    const tasks = await selectRows<Task>('tasks', userId, q => q.eq('date', date))
    const records = await selectRows<DailyRecord>('daily_records', userId, q =>
      q.eq('date', date),
    )
    const record = records[0]
    if (!record) return null

    const score = calculateDayScore(tasks, record.mood, record.energy_am, record.energy_pm)
    if (record.day_score !== score) {
      await updateRow('daily_records', record.id, { day_score: score })
      return score
    }
    return record.day_score
  } catch (err) {
    console.error('Failed to refresh day score:', err)
    return null
  }
}
