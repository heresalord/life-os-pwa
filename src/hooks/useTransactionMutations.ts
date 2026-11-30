import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useDb } from '../db/DbContext'
import type { LifeOSDatabase } from '../db'
import { enqueueOutboxItem } from '../lib/sync'
import { useAuth } from './useAuth'
import type { Wallet } from '../db/schema'
import { QK } from '../lib/queryKeys'

type AnyItem = { id: string; [key: string]: unknown }

async function adjustWalletBalance(
  db: LifeOSDatabase,
  walletId: string,
  amount: number,
  type: 'income' | 'expense' | 'adjustment',
  operation: 'add' | 'remove'
) {
  const wallet = await db.wallets.get(walletId)
  if (!wallet) return

  let diff: number
  if (type === 'adjustment') {
    diff = amount
  } else {
    diff = type === 'expense' ? -amount : amount
  }
  if (operation === 'remove') diff = -diff

  const newBalance = Number(wallet.balance) + diff
  const now = new Date().toISOString()
  await db.wallets.update(walletId, { balance: newBalance, updated_at: now })
  const updatedWallet = await db.wallets.get(walletId)
  if (updatedWallet) {
    await enqueueOutboxItem(
      db,
      'wallets',
      'update',
      walletId,
      updatedWallet as unknown as Record<string, unknown>,
      wallet.updated_at || null
    )
  }
}

export function useTransactionMutations(date: string) {
  const db = useDb()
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
    }) => {
      if (!user) return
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
        const wallet = await db.wallets.get(walletId)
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

      const tx = {
        id: crypto.randomUUID(),
        user_id: user.id,
        date: payload.date,
        amount: payload.amount,
        type: payload.type,
        category: payload.category,
        method: resolvedMethod,
        description: payload.description || null,
        wallet_id: walletId,
        transfer_to_wallet_id: null,
        notes: null,
        created_at,
        updated_at: now,
      }

      await db.transaction('rw', [db.transactions, db.wallets, db.outbox], async () => {
        await db.transactions.add(tx as Parameters<typeof db.transactions.add>[0])
        await enqueueOutboxItem(db, 'transactions', 'insert', tx.id, tx, null)

        if (tx.wallet_id) {
          await adjustWalletBalance(
            db,
            tx.wallet_id,
            tx.amount,
            tx.type as 'income' | 'expense' | 'adjustment',
            'add'
          )
        }
      })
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
        id: `opt-${Date.now()}`,
        user_id: user?.id,
        date: payload.date,
        amount: payload.amount,
        type: payload.type,
        category: payload.category,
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
      await db.transaction('rw', [db.transactions, db.wallets, db.outbox], async () => {
        const existing = await db.transactions.get(id)
        if (!existing) return

        const nextUpdates: Record<string, unknown> = {
          ...updates,
          updated_at: new Date().toISOString(),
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
          let resolvedMethod = 'card'
          if (newWalletId) {
            const wallet = await db.wallets.get(newWalletId)
            if (wallet) {
              if (wallet.type === 'cash') resolvedMethod = 'cash'
              else if (wallet.type === 'credit') resolvedMethod = 'card'
              else if (wallet.type === 'bank' || wallet.type === 'savings')
                resolvedMethod = 'bank transfer'
            }
          }
          nextUpdates.method = resolvedMethod
        }

        await db.transactions.update(
          id,
          nextUpdates as Parameters<typeof db.transactions.update>[1]
        )
        const updated = await db.transactions.get(id)
        if (updated) {
          await enqueueOutboxItem(
            db,
            'transactions',
            'update',
            id,
            updated as unknown as Record<string, unknown>,
            existing.updated_at || null
          )

          if (existing.wallet_id) {
            await adjustWalletBalance(
              db,
              existing.wallet_id,
              Number(existing.amount),
              existing.type as 'income' | 'expense' | 'adjustment',
              'remove'
            )
          }
          if (updated.wallet_id) {
            await adjustWalletBalance(
              db,
              updated.wallet_id,
              Number(updated.amount),
              updated.type as 'income' | 'expense' | 'adjustment',
              'add'
            )
          }
        }
      })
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
      const now = new Date().toISOString()
      await db.transaction('rw', [db.transactions, db.wallets, db.outbox], async () => {
        const tx = await db.transactions.get(id)
        await db.transactions.delete(id)
        await enqueueOutboxItem(db, 'transactions', 'delete', id, {
          id,
          deleted_at: now,
          updated_at: now,
        })

        if (tx && tx.wallet_id) {
          await adjustWalletBalance(
            db,
            tx.wallet_id,
            Number(tx.amount),
            tx.type as 'income' | 'expense' | 'adjustment',
            'remove'
          )
        }
      })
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

  return { addTransaction, updateTransaction, deleteTransaction }
}
