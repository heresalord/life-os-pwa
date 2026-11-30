import { useQuery } from '@tanstack/react-query'
import { useDb } from '../db/DbContext'
import { useAuth } from './useAuth'
import { QK } from '../lib/queryKeys'

export function useInboxQuery(processedOnly = false) {
  const db = useDb()
  const { user } = useAuth()
  return useQuery({
    queryKey: QK.inbox(processedOnly, user?.id ?? ''),
    enabled: !!user,
    staleTime: 30_000,
    refetchOnWindowFocus: true,
    queryFn: async () => {
      const all = await db.inbox_items
        .where('processed')
        .equals(processedOnly ? 1 : 0)
        .reverse()
        .sortBy('captured_at')
      return all.filter(i => !(i as { deleted_at?: string | null }).deleted_at)
    },
  })
}
