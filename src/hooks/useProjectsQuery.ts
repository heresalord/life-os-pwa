import { useQuery } from '@tanstack/react-query'
import { useDb } from '../db/DbContext'
import { useAuth } from './useAuth'
import { QK } from '../lib/queryKeys'

export function useProjectsQuery() {
  const db = useDb()
  const { user } = useAuth()
  return useQuery({
    queryKey: QK.projects(user?.id ?? ''),
    enabled: !!user,
    staleTime: 30_000,
    queryFn: async () => {
      const local = await db.projects.orderBy('created_at').toArray()
      return local.filter(p => !(p as { deleted_at?: string | null }).deleted_at)
    },
  })
}
