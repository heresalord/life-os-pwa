import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useDb } from '../db/DbContext'
import { useAuth } from './useAuth'
import { enqueueOutboxItem } from '../lib/sync'
import { QK } from '../lib/queryKeys'
import type { ReadingGoal } from '../db/schema'

export function useReadingGoalsQuery() {
  const db = useDb()
  const { user } = useAuth()
  return useQuery({
    queryKey: QK.readingGoals(user?.id ?? ''),
    enabled: !!user,
    staleTime: 30_000,
    queryFn: async () => {
      const local = await db.reading_goals.where('user_id').equals(user!.id).toArray()
      return local.filter(
        g => !(g as { deleted_at?: string | null }).deleted_at
      ) as ReadingGoal[]
    },
  })
}

export function useSaveReadingGoalMutation() {
  const db = useDb()
  const { user } = useAuth()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (payload: {
      year: number
      target_books: number
      target_pages: number | null
    }) => {
      if (!user) return

      const existing = await db.reading_goals
        .where({ user_id: user.id, year: payload.year })
        .first()

      const now = new Date().toISOString()
      const goal: ReadingGoal = {
        id: existing?.id || crypto.randomUUID(),
        user_id: user.id,
        year: payload.year,
        target_books: payload.target_books,
        target_pages: payload.target_pages,
        created_at: existing?.created_at || now,
        updated_at: now,
      }

      await db.transaction('rw', [db.reading_goals, db.outbox], async () => {
        await db.reading_goals.put(goal)
        await enqueueOutboxItem(
          db,
          'reading_goals',
          existing ? 'update' : 'insert',
          goal.id,
          goal as unknown as Record<string, unknown>,
          existing?.updated_at || null
        )
      })
      return goal
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: QK.readingGoals(user?.id ?? '') })
    },
  })
}
