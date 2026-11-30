import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useDb } from '../db/DbContext'
import { useAuth } from './useAuth'
import { enqueueOutboxItem } from '../lib/sync'
import { QK } from '../lib/queryKeys'
import { calculateDayScore } from '../lib/scoreUtils'

export function useDailyRecord(date: string) {
  const db = useDb()
  const { user } = useAuth()
  const qc = useQueryClient()

  const query = useQuery({
    queryKey: QK.dailyRecord(date, user?.id ?? ''),
    enabled: !!user,
    staleTime: 30_000,
    queryFn: async () => {
      const local = await db.daily_records.where('date').equals(date).first()
      if (!local || (local as { deleted_at?: string | null }).deleted_at) return null
      return local
    },
  })

  const upsert = useMutation({
    mutationFn: async (payload: Record<string, unknown>) => {
      if (!user) return
      const existing = await db.daily_records.where('date').equals(date).first()
      const tasks = (await db.tasks.where('date').equals(date).toArray()).filter(
        t => !(t as { deleted_at?: string | null }).deleted_at
      )

      const mood =
        payload.mood !== undefined ? (payload.mood as number | null) : (existing?.mood ?? null)
      const energy_am =
        payload.energy_am !== undefined
          ? (payload.energy_am as number | null)
          : (existing?.energy_am ?? null)
      const energy_pm =
        payload.energy_pm !== undefined
          ? (payload.energy_pm as number | null)
          : (existing?.energy_pm ?? null)
      const score = calculateDayScore(tasks, mood, energy_am, energy_pm)
      const now = new Date().toISOString()

      const record = {
        ...(existing ?? {}),
        ...payload,
        id: existing?.id ?? crypto.randomUUID(),
        user_id: user.id,
        date,
        day_score: score,
        updated_at: now,
        created_at: existing?.created_at ?? now,
      }

      await db.transaction('rw', [db.daily_records, db.outbox], async () => {
        await db.daily_records.put(record as Parameters<typeof db.daily_records.put>[0])
        await enqueueOutboxItem(
          db,
          'daily_records',
          existing ? 'update' : 'insert',
          record.id,
          record,
          existing?.updated_at || null
        )
      })
      return record
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: QK.dailyRecord(date, user?.id ?? '') })
      qc.invalidateQueries({ queryKey: QK.dailyRecordsRangeAll() })
    },
  })

  return { ...query, upsert }
}
