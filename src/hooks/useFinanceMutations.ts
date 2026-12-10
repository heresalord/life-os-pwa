import { useMutation, useQueryClient } from '@tanstack/react-query'
import type { Wallet, Budget, SavingsGoal, Debt } from '../types/models'
import { insertRow, softDeleteRow, updateRow } from '../lib/online'
import { useAuth } from './useAuth'
import { QK } from '../lib/queryKeys'
import { showToast } from '../lib/toast'
import { translateCurrent } from '../i18n'
import { logger } from '../lib/logger'

export function useFinanceMutations() {
  const { user } = useAuth()
  const qc = useQueryClient()

  // ── Wallets ──────────────────────────────────────────────────────────
  const addWallet = useMutation({
    mutationFn: async (
      wallet: Omit<Wallet, 'id' | 'created_at' | 'updated_at' | 'user_id' | 'archived'> & {
        archived?: boolean
      }
    ) => {
      if (!user) throw new Error('User not authenticated')
      const now = new Date().toISOString()
      const newWallet: Wallet = {
        id: crypto.randomUUID(),
        user_id: user.id,
        name: wallet.name,
        type: wallet.type,
        currency: wallet.currency || 'USD',
        balance: wallet.balance ?? 0,
        color: wallet.color ?? null,
        archived: wallet.archived ?? false,
        created_at: now,
        updated_at: now,
      }
      return insertRow<Wallet>('wallets', { ...newWallet, deleted_at: null })
    },
    meta: { suppressErrorToast: true },
    onError: (err) => {
      logger.error('finance', 'addWallet failed', err)
      showToast(translateCurrent('errors.unknown'), 'error')
    },
    onSettled: () => qc.invalidateQueries({ queryKey: QK.wallets(user?.id ?? '') }),
  })

  const updateWallet = useMutation({
    mutationFn: async ({ id, updates }: { id: string; updates: Partial<Wallet> }) => {
      await updateRow('wallets', id, updates as Record<string, unknown>)
    },
    onSettled: () => qc.invalidateQueries({ queryKey: QK.wallets(user?.id ?? '') }),
  })

  const deleteWallet = useMutation({
    mutationFn: async (id: string) => {
      await softDeleteRow('wallets', id)
    },
    onSettled: () => qc.invalidateQueries({ queryKey: QK.wallets(user?.id ?? '') }),
  })

  // ── Budgets ──────────────────────────────────────────────────────────
  const addBudget = useMutation({
    mutationFn: async (budget: Omit<Budget, 'id' | 'created_at' | 'updated_at' | 'user_id'>) => {
      if (!user) throw new Error('User not authenticated')
      const now = new Date().toISOString()
      const newBudget = {
        ...budget,
        id: crypto.randomUUID(),
        user_id: user.id,
        created_at: now,
        updated_at: now,
      } as Budget
      return insertRow('budgets', { ...newBudget, deleted_at: null })
    },
    onSettled: () => qc.invalidateQueries({ queryKey: QK.budgets(user?.id ?? '') }),
  })

  const deleteBudget = useMutation({
    mutationFn: async (id: string) => {
      await softDeleteRow('budgets', id)
    },
    onSettled: () => qc.invalidateQueries({ queryKey: QK.budgets(user?.id ?? '') }),
  })

  const updateBudget = useMutation({
    mutationFn: async ({
      id,
      updates,
    }: {
      id: string
      updates: Partial<Pick<Budget, 'category' | 'period' | 'limit_amount'>>
    }) => {
      await updateRow('budgets', id, updates as Record<string, unknown>)
    },
    onSettled: () => qc.invalidateQueries({ queryKey: QK.budgets(user?.id ?? '') }),
  })

  // ── Savings Goals ─────────────────────────────────────────────────────
  const addSavingsGoal = useMutation({
    mutationFn: async (
      goal: Omit<SavingsGoal, 'id' | 'created_at' | 'updated_at' | 'user_id'>
    ) => {
      if (!user) throw new Error('User not authenticated')
      const now = new Date().toISOString()
      const newGoal = {
        ...goal,
        id: crypto.randomUUID(),
        user_id: user.id,
        created_at: now,
        updated_at: now,
      } as SavingsGoal
      return insertRow('savings_goals', { ...newGoal, deleted_at: null })
    },
    onSettled: () => qc.invalidateQueries({ queryKey: QK.savingsGoals(user?.id ?? '') }),
  })

  const updateSavingsGoal = useMutation({
    mutationFn: async ({ id, updates }: { id: string; updates: Partial<SavingsGoal> }) => {
      await updateRow('savings_goals', id, updates as Record<string, unknown>)
    },
    onSettled: () => qc.invalidateQueries({ queryKey: QK.savingsGoals(user?.id ?? '') }),
  })

  const deleteSavingsGoal = useMutation({
    mutationFn: async (id: string) => {
      await softDeleteRow('savings_goals', id)
    },
    onSettled: () => qc.invalidateQueries({ queryKey: QK.savingsGoals(user?.id ?? '') }),
  })

  // ── Debts ─────────────────────────────────────────────────────────────
  const addDebt = useMutation({
    mutationFn: async (debt: Omit<Debt, 'id' | 'created_at' | 'updated_at' | 'user_id'>) => {
      if (!user) throw new Error('User not authenticated')
      const now = new Date().toISOString()
      const newDebt = {
        ...debt,
        id: crypto.randomUUID(),
        user_id: user.id,
        created_at: now,
        updated_at: now,
      } as Debt
      return insertRow('debts', { ...newDebt, deleted_at: null })
    },
    onSettled: () => qc.invalidateQueries({ queryKey: QK.debts(user?.id ?? '') }),
  })

  const updateDebt = useMutation({
    mutationFn: async ({ id, updates }: { id: string; updates: Partial<Debt> }) => {
      await updateRow('debts', id, updates as Record<string, unknown>)
    },
    onSettled: () => qc.invalidateQueries({ queryKey: QK.debts(user?.id ?? '') }),
  })

  const deleteDebt = useMutation({
    mutationFn: async (id: string) => {
      await softDeleteRow('debts', id)
    },
    onSettled: () => qc.invalidateQueries({ queryKey: QK.debts(user?.id ?? '') }),
  })

  const toggleDebtPaid = useMutation({
    mutationFn: async ({ id, paid }: { id: string; paid: boolean }) => {
      await updateRow('debts', id, { paid })
    },
    onSettled: () => qc.invalidateQueries({ queryKey: QK.debts(user?.id ?? '') }),
  })

  return {
    addWallet,
    updateWallet,
    deleteWallet,
    addBudget,
    deleteBudget,
    updateBudget,
    addSavingsGoal,
    updateSavingsGoal,
    deleteSavingsGoal,
    addDebt,
    updateDebt,
    deleteDebt,
    toggleDebtPaid,
  }
}
