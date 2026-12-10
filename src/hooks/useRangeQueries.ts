import { useQuery } from '@tanstack/react-query'
import { useAuth } from './useAuth'
import { QK } from '../lib/queryKeys'
import { selectRows } from '../lib/online'
import type { DailyRecord, Transaction } from '../types/models'

export function useTransactionsRange(from: string, to: string) {
  const { user } = useAuth()
  return useQuery({
    queryKey: QK.transactionsRange(from, to, user?.id ?? ''),
    enabled: !!user && !!from && !!to,
    staleTime: 30_000,
    queryFn: async () =>
      selectRows<Transaction>('transactions', user!.id, q =>
        q.gte('date', from).lte('date', to).order('created_at', { ascending: false }),
      ),
  })
}

export function useDailyRecordsRange(from: string, to: string) {
  const { user } = useAuth()
  return useQuery({
    queryKey: QK.dailyRecordsRange(from, to, user?.id ?? ''),
    enabled: !!user && !!from && !!to,
    staleTime: 30_000,
    queryFn: async () =>
      selectRows<DailyRecord>('daily_records', user!.id, q =>
        q.gte('date', from).lte('date', to).order('date', { ascending: true }),
      ),
  })
}
