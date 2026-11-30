import type { LifeOSDatabase } from '../db'
import { enqueueOutboxItem } from './sync'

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

export async function syncDayScore(db: LifeOSDatabase, userId: string, date: string) {
  try {
    const tasks = (await db.tasks.where('date').equals(date).toArray()).filter(
      t => !(t as { deleted_at?: string | null }).deleted_at
    )
    const record = await db.daily_records
      .where('date')
      .equals(date)
      .filter(r => r.user_id === userId && !(r as { deleted_at?: string | null }).deleted_at)
      .first()
    if (!record) return null

    const score = calculateDayScore(tasks, record.mood, record.energy_am, record.energy_pm)

    if (record.day_score !== score) {
      const updatedRecord = {
        ...record,
        day_score: score,
        updated_at: new Date().toISOString(),
      }
      await db.transaction('rw', [db.daily_records, db.outbox], async () => {
        await db.daily_records.put(
          updatedRecord as Parameters<LifeOSDatabase['daily_records']['put']>[0]
        )
        await enqueueOutboxItem(
          db,
          'daily_records',
          'update',
          updatedRecord.id,
          updatedRecord as unknown as Record<string, unknown>,
          record.updated_at || null
        )
      })
      return score
    }
    return record.day_score
  } catch (err) {
    console.error('Failed to sync day score:', err)
    return null
  }
}
