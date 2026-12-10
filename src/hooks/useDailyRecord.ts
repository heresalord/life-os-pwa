import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useAuth } from './useAuth'
import { QK } from '../lib/queryKeys'
import { calculateDayScore } from '../lib/scoreUtils'
import { selectRows, upsertRow } from '../lib/online'
import type { DailyRecord, Task } from '../types/models'

export function useDailyRecord(date: string) {
  const { user } = useAuth()
  const qc = useQueryClient()

  const query = useQuery({
    queryKey: QK.dailyRecord(date, user?.id ?? ''),
    enabled: !!user,
    staleTime: 30_000,
    queryFn: async () => {
      const records = await selectRows<DailyRecord>('daily_records', user!.id, q =>
        q.eq('date', date).order('updated_at', { ascending: false }),
      )
      return records[0] ?? null
    },
  })

  const upsert = useMutation({
    mutationFn: async (payload: Record<string, unknown>) => {
      if (!user) throw new Error('User not authenticated')
      const [records, tasks] = await Promise.all([
        selectRows<DailyRecord>('daily_records', user.id, q => q.eq('date', date)),
        selectRows<Task>('tasks', user.id, q => q.eq('date', date)),
      ])
      const existing = records[0] ?? null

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

      // Natural-key upsert on (user_id, date).
      return upsertRow<DailyRecord>(
        'daily_records',
        {
          ...(existing ?? {}),
          ...payload,
          user_id: user.id,
          date,
          day_score: score,
          deleted_at: null,
          updated_at: new Date().toISOString(),
        } as Record<string, unknown>,
        'user_id,date',
      )
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: QK.dailyRecord(date, user?.id ?? '') })
      qc.invalidateQueries({ queryKey: QK.dailyRecordsRangeAll() })
      qc.invalidateQueries({ queryKey: QK.dailyRecordsAll() })
    },
  })

  return { ...query, upsert }
}
