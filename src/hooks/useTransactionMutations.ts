import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useAuth } from './useAuth'
import type { Transaction, Wallet } from '../types/models'
import { QK } from '../lib/queryKeys'
import { callRpc } from '../lib/rpc'
import {
  insertRow,
  isMissingFunctionError,
  selectRow,
  softDeleteRow,
  throwIfError,
  updateRow,
} from '../lib/online'
import {
  validateTransactionInput,
  walletDelta,
  type TransactionType,
} from '../lib/domainHelpers'

type AnyItem = { id: string; [key: string]: unknown }

function methodForWallet(wallet: Wallet | null | undefined): string {
  if (!wallet) return 'card'
  if (wallet.type === 'cash') return 'cash'
  if (wallet.type === 'credit') return 'card'
  if (wallet.type === 'bank' || wallet.type === 'savings') return 'bank transfer'
  return 'card'
}

/**
 * Apply a signed balance delta atomically via RPC. Falls back to a
 * read-modify-write only while the online-first migration is not yet
 * deployed to the target project.
 */
async function applyWalletDelta(walletId: string, diff: number): Promise<void> {
  if (diff === 0) return
  const { error } = await callRpc('apply_wallet_delta', {
    p_wallet_id: walletId,
    p_delta: diff,
  })
  if (!error) return
  if (!isMissingFunctionError(error)) throwIfError(error)
  const wallet = await selectRow<Wallet>('wallets', walletId)
  if (!wallet) return
  await updateRow('wallets', walletId, {
    balance: Math.round((Number(wallet.balance) + diff) * 100) / 100,
  })
}

async function adjustWalletBalance(
  walletId: string,
  amount: number,
  type: 'income' | 'expense' | 'adjustment',
  operation: 'add' | 'remove'
) {
  await applyWalletDelta(walletId, walletDelta(type, amount, operation))
}

function assertValidTransaction(input: {
  type: string
  amount: number
  fee?: number | null
  category?: string | null
  date?: string
}): void {
  const error = validateTransactionInput(input)
  if (error) throw new Error(error)
}

export function useTransactionMutations(date: string) {
  const { user } = useAuth()
  const qc = useQueryClient()
  const queryKey = QK.transactions(date, user?.id ?? '')

  // Invalidate both the date-specific query AND all range queries
  const invalidateAll = () => {
    qc.invalidateQueries({ queryKey: QK.transactionsAll() })
    qc.invalidateQueries({ queryKey: QK.transactionsRangeAll() })
    qc.invalidateQueries({ queryKey: QK.wallets(user?.id ?? '') })
  }

  const addTransaction = useMutation({
    mutationFn: async (payload: {
      amount: number
      type: 'income' | 'expense' | 'adjustment'
      category: string
      wallet_id?: string | null
      method?: string
      description?: string
      date: string
      time?: string
      fee?: number
    }) => {
      if (!user) throw new Error('User not authenticated')
      assertValidTransaction({
        type: payload.type,
        amount: payload.amount,
        fee: payload.fee,
        category: payload.category,
        date: payload.date,
      })
      const fee = payload.fee ?? 0
      const amount =
        payload.type === 'expense'
          ? payload.amount + fee
          : payload.type === 'income'
            ? Math.max(0, payload.amount - fee)
            : payload.amount
      if (amount <= 0 && payload.type !== 'adjustment') {
        throw new Error('Amount after fee must be greater than zero')
      }
      const now = new Date().toISOString()
      const created_at = payload.time
        ? new Date(`${payload.date}T${payload.time}:00`).toISOString()
        : now

      let walletId: string | null = payload.wallet_id || null
      if (
        !walletId &&
        payload.method &&
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(payload.method)
      ) {
        walletId = payload.method
      }

      let resolvedMethod = 'card'
      if (walletId) {
        resolvedMethod = methodForWallet(await selectRow<Wallet>('wallets', walletId))
      } else if (
        payload.method &&
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(payload.method)
      ) {
        resolvedMethod = payload.method
      }

      const txId = crypto.randomUUID()
      if (walletId) {
        // Atomic insert + balance delta (idempotent on tx id).
        const { data, error } = await callRpc<{ transaction: Transaction }>(
          'record_wallet_transaction',
          {
            p_id: txId,
            p_wallet_id: walletId,
            p_type: payload.type,
            p_amount: amount,
            p_category: payload.category.trim(),
            p_date: payload.date,
            p_description: payload.description || null,
            p_method: resolvedMethod,
          },
        )
        if (!error && data?.transaction) return data.transaction
        if (error && !isMissingFunctionError(error)) throwIfError(error)
        // RPC not deployed yet: direct insert + delta below.
      }

      const tx = await insertRow<Transaction>('transactions', {
        id: txId,
        user_id: user.id,
        date: payload.date,
        amount,
        type: payload.type,
        category: payload.category.trim(),
        method: resolvedMethod,
        description: payload.description || null,
        wallet_id: walletId,
        transfer_to_wallet_id: null,
        notes: null,
        deleted_at: null,
        created_at,
        updated_at: now,
      })
      if (walletId) {
        await adjustWalletBalance(walletId, amount, payload.type, 'add')
      }
      return tx
    },
    onMutate: async (payload) => {
      await qc.cancelQueries({ queryKey })
      await qc.cancelQueries({ queryKey: QK.transactionsRangeAll() })
      const previous = qc.getQueryData<AnyItem[]>(queryKey)

      let walletId: string | null = payload.wallet_id || null
      if (
        !walletId &&
        payload.method &&
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(payload.method)
      ) {
        walletId = payload.method
      }

      let resolvedMethod = 'card'
      if (walletId) {
        const cachedWallets = qc.getQueryData<Wallet[]>(QK.wallets(user?.id ?? '')) || []
        const wallet = cachedWallets.find(w => w.id === walletId)
        if (wallet) {
          if (wallet.type === 'cash') resolvedMethod = 'cash'
          else if (wallet.type === 'credit') resolvedMethod = 'card'
          else if (wallet.type === 'bank' || wallet.type === 'savings')
            resolvedMethod = 'bank transfer'
        }
      } else if (
        payload.method &&
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(payload.method)
      ) {
        resolvedMethod = payload.method
      }

      const optimistic: AnyItem = {
        id: `opt-${crypto.randomUUID()}`,
        user_id: user?.id,
        date: payload.date,
        amount: payload.amount,
        type: payload.type,
        category: payload.category.trim(),
        method: resolvedMethod,
        description: payload.description || null,
        wallet_id: walletId,
        notes: null,
        created_at: payload.time
          ? new Date(`${payload.date}T${payload.time}:00`).toISOString()
          : new Date().toISOString(),
      }

      qc.setQueryData<AnyItem[]>(queryKey, old => [...(old ?? []), optimistic])

      const previousRanges: Array<{
        queryKey: readonly unknown[]
        data: AnyItem[] | undefined
      }> = []
      qc.getQueryCache()
        .findAll({ queryKey: QK.transactionsRangeAll() })
        .forEach(query => {
          const [, from, to] = query.queryKey as [string, string, string, string]
          if (from && to && payload.date >= from && payload.date <= to) {
            previousRanges.push({
              queryKey: query.queryKey,
              data: query.state.data as AnyItem[] | undefined,
            })
            qc.setQueryData<AnyItem[]>(query.queryKey as string[], old => {
              const base = old ?? []
              return [...base, optimistic].sort(
                (a, b) =>
                  new Date(b.created_at as string).getTime() -
                  new Date(a.created_at as string).getTime()
              )
            })
          }
        })

      return { previous, previousRanges }
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.previous !== undefined) qc.setQueryData(queryKey, ctx.previous)
      ctx?.previousRanges?.forEach(({ queryKey: qk, data }) => qc.setQueryData(qk, data))
    },
    onSettled: () => invalidateAll(),
  })

  const updateTransaction = useMutation({
    mutationFn: async ({ id, updates }: { id: string; updates: Record<string, unknown> }) => {
      const existing = await selectRow<Transaction>('transactions', id)
      if (!existing) throw new Error('Transaction not found')
      assertValidTransaction({
        type: (updates.type as string) ?? existing.type,
        amount: updates.amount !== undefined ? Number(updates.amount) : Number(existing.amount),
        category: (updates.category as string) ?? existing.category,
        date: (updates.date as string) ?? existing.date,
      })
      const nextUpdates: Record<string, unknown> = { ...updates }
      if (typeof nextUpdates.category === 'string') {
        nextUpdates.category = nextUpdates.category.trim()
      }
      if (nextUpdates.date || nextUpdates.time) {
        const baseDate = (nextUpdates.date as string) ?? existing.date ?? date
        const existingTime = existing.created_at
          ? new Date(existing.created_at).toTimeString().slice(0, 5)
          : '00:00'
        const baseTime = (nextUpdates.time as string) ?? existingTime
        nextUpdates.created_at = new Date(`${baseDate}T${baseTime}:00`).toISOString()
        delete nextUpdates.time
      }
      if ('wallet_id' in nextUpdates) {
        const newWalletId = nextUpdates.wallet_id as string | null
        nextUpdates.method = newWalletId
          ? methodForWallet(await selectRow<Wallet>('wallets', newWalletId))
          : 'card'
      }

      const updated = await updateRow<Transaction>('transactions', id, nextUpdates)
      // Reverse the old balance effect, apply the new one (atomic deltas).
      if (existing.wallet_id) {
        await adjustWalletBalance(
          existing.wallet_id,
          Number(existing.amount),
          existing.type as 'income' | 'expense' | 'adjustment',
          'remove'
        )
      }
      if (updated.wallet_id) {
        await adjustWalletBalance(
          updated.wallet_id,
          Number(updated.amount),
          updated.type as 'income' | 'expense' | 'adjustment',
          'add'
        )
      }
      return updated
    },
    onMutate: async ({ id, updates }) => {
      await qc.cancelQueries({ queryKey: QK.transactionsAll() })
      await qc.cancelQueries({ queryKey: QK.transactionsRangeAll() })
      const previous = qc.getQueryData<AnyItem[]>(queryKey)

      const refinedUpdates = { ...updates }
      if ('wallet_id' in refinedUpdates) {
        const newWalletId = refinedUpdates.wallet_id as string | null
        let resolvedMethod = 'card'
        if (newWalletId) {
          const cachedWallets = qc.getQueryData<Wallet[]>(QK.wallets(user?.id ?? '')) || []
          const wallet = cachedWallets.find(w => w.id === newWalletId)
          if (wallet) {
            if (wallet.type === 'cash') resolvedMethod = 'cash'
            else if (wallet.type === 'credit') resolvedMethod = 'card'
            else if (wallet.type === 'bank' || wallet.type === 'savings')
              resolvedMethod = 'bank transfer'
          }
        }
        refinedUpdates.method = resolvedMethod
      }

      qc.setQueriesData<AnyItem[]>(
        { queryKey: QK.transactionsAll() },
        old => (old ?? []).map(t => (t.id === id ? { ...t, ...refinedUpdates } : t))
      )
      qc.setQueriesData<AnyItem[]>(
        { queryKey: QK.transactionsRangeAll() },
        old => (old ?? []).map(t => (t.id === id ? { ...t, ...refinedUpdates } : t))
      )
      return { previous }
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.previous !== undefined) qc.setQueryData(queryKey, ctx.previous)
    },
    onSettled: () => invalidateAll(),
  })

  const deleteTransaction = useMutation({
    mutationFn: async (id: string) => {
      const tx = await selectRow<Transaction>('transactions', id)
      await softDeleteRow('transactions', id)
      if (tx?.wallet_id) {
        await adjustWalletBalance(
          tx.wallet_id,
          Number(tx.amount),
          tx.type as 'income' | 'expense' | 'adjustment',
          'remove'
        )
      }
    },
    onMutate: async (id) => {
      await qc.cancelQueries({ queryKey: QK.transactionsAll() })
      await qc.cancelQueries({ queryKey: QK.transactionsRangeAll() })
      const previous = qc.getQueryData<AnyItem[]>(queryKey)

      const previousRanges: Array<{
        queryKey: readonly unknown[]
        data: AnyItem[] | undefined
      }> = []
      qc.getQueryCache()
        .findAll({ queryKey: QK.transactionsRangeAll() })
        .forEach(query => {
          previousRanges.push({
            queryKey: query.queryKey,
            data: query.state.data as AnyItem[] | undefined,
          })
        })

      qc.setQueriesData<AnyItem[]>(
        { queryKey: QK.transactionsAll() },
        old => (old ?? []).filter(t => t.id !== id)
      )
      qc.setQueriesData<AnyItem[]>(
        { queryKey: QK.transactionsRangeAll() },
        old => (old ?? []).filter(t => t.id !== id)
      )
      return { previous, previousRanges }
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.previous !== undefined) qc.setQueryData(queryKey, ctx.previous)
      ctx?.previousRanges?.forEach(({ queryKey: qk, data }) => qc.setQueryData(qk, data))
    },
    onSettled: () => invalidateAll(),
  })

  /**
   * Atomic, idempotent wallet-to-wallet transfer via RPC: both legs and
   * both balance deltas in one server transaction. Cross-currency
   * transfers are rejected — there is no FX policy.
   */
  const addTransfer = useMutation({
    mutationFn: async (payload: {
      amount: number
      from_wallet_id: string
      to_wallet_id: string
      date: string
      description?: string
      idempotency_key?: string
    }) => {
      if (!user) throw new Error('User not authenticated')
      assertValidTransaction({
        type: 'expense',
        amount: payload.amount,
        category: 'transfer',
        date: payload.date,
      })
      if (payload.from_wallet_id === payload.to_wallet_id) {
        throw new Error('Transfer source and destination must differ')
      }
      const [fromWallet, toWallet] = await Promise.all([
        selectRow<Wallet>('wallets', payload.from_wallet_id),
        selectRow<Wallet>('wallets', payload.to_wallet_id),
      ])
      if (!fromWallet || !toWallet) throw new Error('Transfer wallet not found')
      if (fromWallet.currency !== toWallet.currency) {
        throw new Error(
          `Cross-currency transfer (${fromWallet.currency} to ${toWallet.currency}) is not supported`
        )
      }

      const idempotencyKey = payload.idempotency_key ?? crypto.randomUUID()
      const { data, error } = await callRpc<{
        outgoing: Transaction
        incoming: Transaction
        replayed: boolean
      }>('transfer_between_wallets', {
        p_from_wallet_id: payload.from_wallet_id,
        p_to_wallet_id: payload.to_wallet_id,
        p_amount: payload.amount,
        p_date: payload.date,
        p_description: payload.description || null,
        p_idempotency_key: idempotencyKey,
      })
      if (!error && data) {
        return {
          transferId: idempotencyKey,
          outId: data.outgoing?.id,
          inId: data.incoming?.id,
          alreadyApplied: data.replayed,
        }
      }
      if (error && !isMissingFunctionError(error)) throwIfError(error)

      // RPC not deployed yet: two direct legs + atomic deltas.
      const now = new Date().toISOString()
      const legs = [
        {
          id: crypto.randomUUID(),
          user_id: user.id,
          date: payload.date,
          amount: payload.amount,
          type: 'expense' as TransactionType,
          category: 'transfer',
          method: 'bank transfer',
          description: payload.description || `Transfer to ${toWallet.name}`,
          wallet_id: payload.from_wallet_id,
          transfer_to_wallet_id: payload.to_wallet_id,
          notes: null,
          deleted_at: null,
          created_at: now,
          updated_at: now,
        },
        {
          id: crypto.randomUUID(),
          user_id: user.id,
          date: payload.date,
          amount: payload.amount,
          type: 'income' as TransactionType,
          category: 'transfer',
          method: 'bank transfer',
          description: payload.description || `Transfer from ${fromWallet.name}`,
          wallet_id: payload.to_wallet_id,
          transfer_to_wallet_id: payload.from_wallet_id,
          notes: null,
          deleted_at: null,
          created_at: now,
          updated_at: now,
        },
      ]
      for (const leg of legs) {
        await insertRow('transactions', leg)
        await adjustWalletBalance(leg.wallet_id, leg.amount, leg.type, 'add')
      }
      return {
        transferId: idempotencyKey,
        outId: legs[0].id,
        inId: legs[1].id,
        alreadyApplied: false,
      }
    },
    onSettled: () => invalidateAll(),
  })

  return { addTransaction, updateTransaction, deleteTransaction, addTransfer }
}
