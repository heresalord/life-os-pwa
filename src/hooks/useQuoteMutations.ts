import { useMutation, useQueryClient } from '@tanstack/react-query'
import { insertRow, softDeleteRow } from '../lib/online'
import type { Quote } from '../types/models'
import { useAuth } from './useAuth'
import { QK } from '../lib/queryKeys'

/**
 * Mutations scoped to a specific book.
 * The bookId is baked into each mutated row automatically.
 */
export function useQuoteMutations(bookId: string) {
  const { user } = useAuth()
  const qc = useQueryClient()
  const invalidate = () => {
    qc.invalidateQueries({ queryKey: QK.quotes(user?.id ?? '', bookId) })
    qc.invalidateQueries({ queryKey: QK.quotes(user?.id ?? '', null) })
  }

  const addQuote = useMutation({
    mutationFn: async (payload: { text: string; page?: number | null }) => {
      if (!user) throw new Error('User not authenticated')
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
      return insertRow<Quote>('quotes', { ...quote, deleted_at: null })
    },
    onSuccess: () => invalidate(),
  })

  const deleteQuote = useMutation({
    mutationFn: async (id: string) => {
      await softDeleteRow('quotes', id)
    },
    onSuccess: () => invalidate(),
  })

  return { addQuote, deleteQuote }
}
