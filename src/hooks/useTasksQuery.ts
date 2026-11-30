import { useQuery } from '@tanstack/react-query'
import { useDb } from '../db/DbContext'
import { useAuth } from './useAuth'
import { seedRecurringTasks } from '../lib/recurringTasks'
import { getUserLocalDate } from '../lib/dateUtils'
import { useAppStore } from '../store/useAppStore'
import { QK } from '../lib/queryKeys'

export function useTasksQuery(date: string) {
  const db = useDb()
  const { user } = useAuth()
  const { timezone } = useAppStore()
  const today = getUserLocalDate(timezone)

  return useQuery({
    queryKey: QK.tasks(date, user?.id ?? ''),
    enabled: !!user,
    staleTime: 30_000,
    queryFn: async () => {
      if (date === today && user) {
        await seedRecurringTasks(db, user.id, date)
      }

      const all = await db.tasks.where('date').equals(date).sortBy('created_at')
      return all.filter(t => !(t as { deleted_at?: string | null }).deleted_at)
    },
  })
}
