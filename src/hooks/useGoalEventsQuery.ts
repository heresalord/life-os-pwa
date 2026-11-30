import { useQuery } from '@tanstack/react-query'
import { useDb } from '../db/DbContext'
import { useAuth } from './useAuth'
import { QK } from '../lib/queryKeys'

export function useGoalEventsQuery(goalIds: string[]) {
  const db = useDb()
  const { user } = useAuth()
  return useQuery({
    queryKey: QK.goalEvents(goalIds, user?.id ?? ''),
    enabled: !!user && goalIds.length > 0,
    staleTime: 30_000,
    queryFn: async () => {
      const local = await db.goal_events.where('goal_id').anyOf(goalIds).toArray()
      return local
        .filter(e => !(e as { deleted_at?: string | null }).deleted_at)
        .sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''))
    },
  })
}
