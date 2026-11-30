import { useQuery } from '@tanstack/react-query'
import { useDb } from '../db/DbContext'
import { useAuth } from './useAuth'
import { QK } from '../lib/queryKeys'
import type { Wallet, Budget, SavingsGoal, Debt } from '../db/schema'

const isActive = (row: { deleted_at?: string | null }) => !row.deleted_at

export function useWallets() {
  const db = useDb()
  const { user } = useAuth()
  return useQuery<Wallet[]>({
    queryKey: QK.wallets(user?.id ?? ''),
    enabled: !!user,
    staleTime: 30_000,
    queryFn: async () => {
      const local = await db.wallets.toArray()
      return local
        .filter(isActive)
        .sort((a, b) => (a.created_at || '').localeCompare(b.created_at || ''))
    },
  })
}

export function useBudgets() {
  const db = useDb()
  const { user } = useAuth()
  return useQuery<Budget[]>({
    queryKey: QK.budgets(user?.id ?? ''),
    enabled: !!user,
    staleTime: 30_000,
    queryFn: async () => {
      const local = await db.budgets.toArray()
      return local
        .filter(isActive)
        .sort((a, b) => (a.created_at || '').localeCompare(b.created_at || ''))
    },
  })
}

export function useSavingsGoals() {
  const db = useDb()
  const { user } = useAuth()
  return useQuery<SavingsGoal[]>({
    queryKey: QK.savingsGoals(user?.id ?? ''),
    enabled: !!user,
    staleTime: 30_000,
    queryFn: async () => {
      const local = await db.savings_goals.toArray()
      return local
        .filter(isActive)
        .sort((a, b) => (a.created_at || '').localeCompare(b.created_at || ''))
    },
  })
}

export function useDebts() {
  const db = useDb()
  const { user } = useAuth()
  return useQuery<Debt[]>({
    queryKey: QK.debts(user?.id ?? ''),
    enabled: !!user,
    staleTime: 30_000,
    queryFn: async () => {
      const local = await db.debts.toArray()
      return local
        .filter(isActive)
        .sort((a, b) => (a.created_at || '').localeCompare(b.created_at || ''))
    },
  })
}
