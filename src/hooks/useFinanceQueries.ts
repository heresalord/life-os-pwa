import { useQuery } from '@tanstack/react-query'
import { useAuth } from './useAuth'
import { QK } from '../lib/queryKeys'
import { selectRows } from '../lib/online'
import type { Wallet, Budget, SavingsGoal, Debt } from '../types/models'

function useFinanceList<T>(tableName: string, queryKey: readonly unknown[]) {
  const { user } = useAuth()
  return useQuery<T[]>({
    queryKey,
    enabled: !!user,
    staleTime: 30_000,
    queryFn: async () =>
      selectRows<T>(tableName, user!.id, q =>
        q.order('created_at', { ascending: true }),
      ),
  })
}

export function useWallets() {
  const { user } = useAuth()
  return useFinanceList<Wallet>('wallets', QK.wallets(user?.id ?? ''))
}

export function useBudgets() {
  const { user } = useAuth()
  return useFinanceList<Budget>('budgets', QK.budgets(user?.id ?? ''))
}

export function useSavingsGoals() {
  const { user } = useAuth()
  return useFinanceList<SavingsGoal>('savings_goals', QK.savingsGoals(user?.id ?? ''))
}

export function useDebts() {
  const { user } = useAuth()
  return useFinanceList<Debt>('debts', QK.debts(user?.id ?? ''))
}
