import { useQuery } from '@tanstack/react-query'
import { useAuth } from './useAuth'
import { QK } from '../lib/queryKeys'
import { selectRows } from '../lib/online'
import type { Transaction } from '../types/models'

export function useTransactionsQuery(date: string) {
  const { user } = useAuth()
  return useQuery({
    queryKey: QK.transactions(date, user?.id ?? ''),
    enabled: !!user,
    staleTime: 30_000,
    queryFn: async () =>
      selectRows<Transaction>('transactions', user!.id, q =>
        q.eq('date', date).order('created_at', { ascending: false }),
      ),
  })
}
