import { useQuery } from '@tanstack/react-query'
import { useDb } from '../db/DbContext'
import { useAuth } from './useAuth'
import { QK } from '../lib/queryKeys'

export function useTransactionsRange(from: string, to: string) {
  const db = useDb()
  const { user } = useAuth()
  return useQuery({
    queryKey: QK.transactionsRange(from, to, user?.id ?? ''),
    enabled: !!user && !!from && !!to,
    staleTime: 30_000,
    queryFn: async () => {
      const txns = await db.transactions.where('date').between(from, to, true, true).toArray()
      return txns
        .filter(t => !(t as { deleted_at?: string | null }).deleted_at)
        .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
    },
  })
}

export function useDailyRecordsRange(from: string, to: string) {
  const db = useDb()
  const { user } = useAuth()
  return useQuery({
    queryKey: QK.dailyRecordsRange(from, to, user?.id ?? ''),
    enabled: !!user && !!from && !!to,
    staleTime: 30_000,
    queryFn: async () => {
      const records = await db.daily_records.where('date').between(from, to, true, true).sortBy('date')
      return records.filter(r => !(r as { deleted_at?: string | null }).deleted_at)
    },
  })
}
