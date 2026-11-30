import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useDb } from '../db/DbContext'
import type { Wallet, Budget, SavingsGoal, Debt } from '../db/schema'
import { enqueueOutboxItem } from '../lib/sync'
import { useAuth } from './useAuth'
import { QK } from '../lib/queryKeys'

export function useFinanceMutations() {
  const db = useDb()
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
      await db.transaction('rw', [db.wallets, db.outbox], async () => {
        await db.wallets.add(newWallet)
        await enqueueOutboxItem(
          db,
          'wallets',
          'insert',
          newWallet.id,
          newWallet as unknown as Record<string, unknown>,
          null
        )
      })
      return newWallet
    },
    onError: (err) => {
      console.error('[FinanceMutation] addWallet mutation failed:', err)
      window.alert(
        `Failed to add account: ${err instanceof Error ? err.message : 'Unknown error'}`
      )
    },
    onSettled: () => qc.invalidateQueries({ queryKey: QK.wallets(user?.id ?? '') }),
  })

  const updateWallet = useMutation({
    mutationFn: async ({ id, updates }: { id: string; updates: Partial<Wallet> }) => {
      const now = new Date().toISOString()
      await db.transaction('rw', [db.wallets, db.outbox], async () => {
        const existing = await db.wallets.get(id)
        await db.wallets.update(id, { ...updates, updated_at: now })
        const updated = await db.wallets.get(id)
        if (updated) {
          await enqueueOutboxItem(
            db,
            'wallets',
            'update',
            id,
            updated as unknown as Record<string, unknown>,
            existing?.updated_at || null
          )
        }
      })
    },
    onSettled: () => qc.invalidateQueries({ queryKey: QK.wallets(user?.id ?? '') }),
  })

  const deleteWallet = useMutation({
    mutationFn: async (id: string) => {
      const now = new Date().toISOString()
      await db.transaction('rw', [db.wallets, db.outbox], async () => {
        await db.wallets.delete(id)
        await enqueueOutboxItem(db, 'wallets', 'delete', id, {
          id,
          deleted_at: now,
          updated_at: now,
        })
      })
    },
    onSettled: () => qc.invalidateQueries({ queryKey: QK.wallets(user?.id ?? '') }),
  })

  // ── Budgets ──────────────────────────────────────────────────────────
  const addBudget = useMutation({
    mutationFn: async (budget: Omit<Budget, 'id' | 'created_at' | 'updated_at' | 'user_id'>) => {
      if (!user) return
      const now = new Date().toISOString()
      const newBudget = {
        ...budget,
        id: crypto.randomUUID(),
        user_id: user.id,
        created_at: now,
        updated_at: now,
      } as Budget
      await db.transaction('rw', [db.budgets, db.outbox], async () => {
        await db.budgets.add(newBudget)
        await enqueueOutboxItem(
          db,
          'budgets',
          'insert',
          newBudget.id,
          newBudget as unknown as Record<string, unknown>,
          null
        )
      })
      return newBudget
    },
    onSettled: () => qc.invalidateQueries({ queryKey: QK.budgets(user?.id ?? '') }),
  })

  const deleteBudget = useMutation({
    mutationFn: async (id: string) => {
      const now = new Date().toISOString()
      await db.transaction('rw', [db.budgets, db.outbox], async () => {
        await db.budgets.delete(id)
        await enqueueOutboxItem(db, 'budgets', 'delete', id, {
          id,
          deleted_at: now,
          updated_at: now,
        })
      })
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
      const now = new Date().toISOString()
      await db.transaction('rw', [db.budgets, db.outbox], async () => {
        const existing = await db.budgets.get(id)
        await db.budgets.update(id, { ...updates, updated_at: now })
        const updated = await db.budgets.get(id)
        if (updated) {
          await enqueueOutboxItem(
            db,
            'budgets',
            'update',
            id,
            updated as unknown as Record<string, unknown>,
            existing?.updated_at || null
          )
        }
      })
    },
    onSettled: () => qc.invalidateQueries({ queryKey: QK.budgets(user?.id ?? '') }),
  })

  // ── Savings Goals ─────────────────────────────────────────────────────
  const addSavingsGoal = useMutation({
    mutationFn: async (
      goal: Omit<SavingsGoal, 'id' | 'created_at' | 'updated_at' | 'user_id'>
    ) => {
      if (!user) return
      const now = new Date().toISOString()
      const newGoal = {
        ...goal,
        id: crypto.randomUUID(),
        user_id: user.id,
        created_at: now,
        updated_at: now,
      } as SavingsGoal
      await db.transaction('rw', [db.savings_goals, db.outbox], async () => {
        await db.savings_goals.add(newGoal)
        await enqueueOutboxItem(
          db,
          'savings_goals',
          'insert',
          newGoal.id,
          newGoal as unknown as Record<string, unknown>,
          null
        )
      })
      return newGoal
    },
    onSettled: () => qc.invalidateQueries({ queryKey: QK.savingsGoals(user?.id ?? '') }),
  })

  const updateSavingsGoal = useMutation({
    mutationFn: async ({ id, updates }: { id: string; updates: Partial<SavingsGoal> }) => {
      const now = new Date().toISOString()
      await db.transaction('rw', [db.savings_goals, db.outbox], async () => {
        const existing = await db.savings_goals.get(id)
        await db.savings_goals.update(id, { ...updates, updated_at: now })
        const updated = await db.savings_goals.get(id)
        if (updated) {
          await enqueueOutboxItem(
            db,
            'savings_goals',
            'update',
            id,
            updated as unknown as Record<string, unknown>,
            existing?.updated_at || null
          )
        }
      })
    },
    onSettled: () => qc.invalidateQueries({ queryKey: QK.savingsGoals(user?.id ?? '') }),
  })

  const deleteSavingsGoal = useMutation({
    mutationFn: async (id: string) => {
      const now = new Date().toISOString()
      await db.transaction('rw', [db.savings_goals, db.outbox], async () => {
        await db.savings_goals.delete(id)
        await enqueueOutboxItem(db, 'savings_goals', 'delete', id, {
          id,
          deleted_at: now,
          updated_at: now,
        })
      })
    },
    onSettled: () => qc.invalidateQueries({ queryKey: QK.savingsGoals(user?.id ?? '') }),
  })

  // ── Debts ─────────────────────────────────────────────────────────────
  const addDebt = useMutation({
    mutationFn: async (debt: Omit<Debt, 'id' | 'created_at' | 'updated_at' | 'user_id'>) => {
      if (!user) return
      const now = new Date().toISOString()
      const newDebt = {
        ...debt,
        id: crypto.randomUUID(),
        user_id: user.id,
        created_at: now,
        updated_at: now,
      } as Debt
      await db.transaction('rw', [db.debts, db.outbox], async () => {
        await db.debts.add(newDebt)
        await enqueueOutboxItem(
          db,
          'debts',
          'insert',
          newDebt.id,
          newDebt as unknown as Record<string, unknown>,
          null
        )
      })
      return newDebt
    },
    onSettled: () => qc.invalidateQueries({ queryKey: QK.debts(user?.id ?? '') }),
  })

  const updateDebt = useMutation({
    mutationFn: async ({ id, updates }: { id: string; updates: Partial<Debt> }) => {
      const now = new Date().toISOString()
      await db.transaction('rw', [db.debts, db.outbox], async () => {
        const existing = await db.debts.get(id)
        await db.debts.update(id, { ...updates, updated_at: now })
        const updated = await db.debts.get(id)
        if (updated) {
          await enqueueOutboxItem(
            db,
            'debts',
            'update',
            id,
            updated as unknown as Record<string, unknown>,
            existing?.updated_at || null
          )
        }
      })
    },
    onSettled: () => qc.invalidateQueries({ queryKey: QK.debts(user?.id ?? '') }),
  })

  const deleteDebt = useMutation({
    mutationFn: async (id: string) => {
      const now = new Date().toISOString()
      await db.transaction('rw', [db.debts, db.outbox], async () => {
        await db.debts.delete(id)
        await enqueueOutboxItem(db, 'debts', 'delete', id, {
          id,
          deleted_at: now,
          updated_at: now,
        })
      })
    },
    onSettled: () => qc.invalidateQueries({ queryKey: QK.debts(user?.id ?? '') }),
  })

  const toggleDebtPaid = useMutation({
    mutationFn: async ({ id, paid }: { id: string; paid: boolean }) => {
      const now = new Date().toISOString()
      await db.transaction('rw', [db.debts, db.outbox], async () => {
        const existing = await db.debts.get(id)
        await db.debts.update(id, { paid, updated_at: now })
        const updated = await db.debts.get(id)
        if (updated) {
          await enqueueOutboxItem(
            db,
            'debts',
            'update',
            id,
            updated as unknown as Record<string, unknown>,
            existing?.updated_at || null
          )
        }
      })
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
