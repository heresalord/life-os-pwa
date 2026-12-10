import { useQuery } from '@tanstack/react-query'
import { useAuth } from './useAuth'
import { seedRecurringTasks } from '../lib/recurringTasks'
import { getUserLocalDate } from '../lib/dateUtils'
import { useAppStore } from '../store/useAppStore'
import { QK } from '../lib/queryKeys'
import { selectRows } from '../lib/online'
import type { Task } from '../types/models'

export function useTasksQuery(date: string) {
  const { user } = useAuth()
  const { timezone } = useAppStore()
  const today = getUserLocalDate(timezone)

  return useQuery({
    queryKey: QK.tasks(date, user?.id ?? ''),
    enabled: !!user,
    staleTime: 30_000,
    queryFn: async () => {
      if (date === today && user) {
        await seedRecurringTasks(user.id, date)
      }
      return selectRows<Task>('tasks', user!.id, q =>
        q.eq('date', date).order('created_at', { ascending: true }),
      )
    },
  })
}
