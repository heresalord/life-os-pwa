import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useAuth } from './useAuth'
import { QK } from '../lib/queryKeys'
import { selectRows, upsertRow } from '../lib/online'
import type { ReadingGoal } from '../types/models'

export function useReadingGoalsQuery() {
  const { user } = useAuth()
  return useQuery({
    queryKey: QK.readingGoals(user?.id ?? ''),
    enabled: !!user,
    staleTime: 30_000,
    queryFn: async () => selectRows<ReadingGoal>('reading_goals', user!.id),
  })
}

export function useSaveReadingGoalMutation() {
  const { user } = useAuth()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (payload: {
      year: number
      target_books: number
      target_pages: number | null
    }) => {
      if (!user) throw new Error('User not authenticated')
      // Natural-key upsert on (user_id, year).
      return upsertRow<ReadingGoal>(
        'reading_goals',
        {
          user_id: user.id,
          year: payload.year,
          target_books: payload.target_books,
          target_pages: payload.target_pages,
          deleted_at: null,
          updated_at: new Date().toISOString(),
        },
        'user_id,year',
      )
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: QK.readingGoals(user?.id ?? '') })
    },
  })
}
