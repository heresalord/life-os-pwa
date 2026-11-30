import { useQuery } from '@tanstack/react-query'
import { useDb } from '../db/DbContext'
import { useAuth } from './useAuth'
import { QK } from '../lib/queryKeys'

export function useTransactionsQuery(date: string) {
  const db = useDb()
  const { user } = useAuth()
  return useQuery({
    queryKey: QK.transactions(date, user?.id ?? ''),
    enabled: !!user,
    staleTime: 30_000,
    queryFn: async () => {
      const all = await db.transactions
        .where('date')
        .equals(date)
        .reverse()
        .sortBy('created_at')
      return all.filter(t => !(t as { deleted_at?: string | null }).deleted_at)
    },
  })
}
