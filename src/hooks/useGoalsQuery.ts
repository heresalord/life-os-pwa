import { useQuery } from '@tanstack/react-query'
import { useAuth } from './useAuth'
import { QK } from '../lib/queryKeys'
import { selectRow, selectRows } from '../lib/online'
import type { Goal, HabitLog, Milestone } from '../types/models'

export function useGoalsQuery(state = 'active') {
  const { user } = useAuth()
  return useQuery({
    queryKey: QK.goals(state, user?.id ?? ''),
    enabled: !!user,
    staleTime: 30_000,
    // Goals are never silently auto-archived; archiving is explicit only.
    queryFn: async () =>
      selectRows<Goal>('goals', user!.id, q => q.eq('state', state)),
  })
}

export function useGoalQuery(id: string) {
  const { user } = useAuth()
  return useQuery({
    queryKey: QK.goal(id, user?.id ?? ''),
    enabled: !!user && !!id,
    staleTime: 30_000,
    queryFn: async () => selectRow<Goal>('goals', id),
  })
}

export function useHabitLogsQuery(goalId?: string) {
  const { user } = useAuth()
  return useQuery({
    queryKey: QK.habitLogs(goalId, user?.id ?? ''),
    enabled: !!user,
    staleTime: 30_000,
    queryFn: async () =>
      selectRows<HabitLog>('habit_logs', user!.id, q => {
        let query = q.order('date', { ascending: false })
        if (goalId) query = query.eq('goal_id', goalId)
        return query
      }),
  })
}

export function useMilestonesQuery(goalId?: string) {
  const { user } = useAuth()
  return useQuery({
    queryKey: QK.milestones(goalId, user?.id ?? ''),
    enabled: !!user,
    staleTime: 30_000,
    queryFn: async () =>
      selectRows<Milestone>('milestones', user!.id, q => {
        let query = q.order('created_at', { ascending: true })
        if (goalId) query = query.eq('goal_id', goalId)
        return query
      }),
  })
}
