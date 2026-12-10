import { useQuery } from '@tanstack/react-query'
import { useAuth } from './useAuth'
import { QK } from '../lib/queryKeys'
import { selectRows } from '../lib/online'
import type { GoalEvent } from '../types/models'

export function useGoalEventsQuery(goalIds: string[]) {
  const { user } = useAuth()
  return useQuery({
    queryKey: QK.goalEvents(goalIds, user?.id ?? ''),
    enabled: !!user && goalIds.length > 0,
    staleTime: 30_000,
    queryFn: async () =>
      selectRows<GoalEvent>('goal_events', user!.id, q =>
        q.in('goal_id', goalIds).order('created_at', { ascending: false }),
      ),
  })
}
