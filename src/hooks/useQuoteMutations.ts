import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useDb } from '../db/DbContext'
import { enqueueOutboxItem } from '../lib/sync'
import { useAuth } from './useAuth'
import { QK } from '../lib/queryKeys'

/**
 * Mutations scoped to a specific book.
 * The bookId is baked into each mutated row automatically.
 */
export function useQuoteMutations(bookId: string) {
  const db = useDb()
  const { user } = useAuth()
  const qc = useQueryClient()
  const invalidate = () => {
    qc.invalidateQueries({ queryKey: QK.quotes(user?.id ?? '', bookId) })
    qc.invalidateQueries({ queryKey: QK.quotes(user?.id ?? '', null) })
  }

  const addQuote = useMutation({
    mutationFn: async (payload: { text: string; page?: number | null }) => {
      if (!user) return
      const now = new Date().toISOString()
      const quote = {
        id: crypto.randomUUID(),
        user_id: user.id,
        book_id: bookId,
        text: payload.text.trim(),
        page: payload.page ?? null,
        date: now.split('T')[0],
        created_at: now,
        updated_at: now,
      }
      await db.transaction('rw', [db.quotes, db.outbox], async () => {
        await db.quotes.add(quote as Parameters<typeof db.quotes.add>[0])
        await enqueueOutboxItem(db, 'quotes', 'insert', quote.id, quote, null)
      })
      return quote
    },
    onSuccess: () => invalidate(),
  })

  const deleteQuote = useMutation({
    mutationFn: async (id: string) => {
      const now = new Date().toISOString()
      await db.transaction('rw', [db.quotes, db.outbox], async () => {
        await db.quotes.delete(id)
        await enqueueOutboxItem(db, 'quotes', 'delete', id, {
          id,
          deleted_at: now,
          updated_at: now,
        })
      })
    },
    onSuccess: () => invalidate(),
  })

  return { addQuote, deleteQuote }
}
