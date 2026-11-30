import { useQuery } from '@tanstack/react-query'
import { useDb } from '../db/DbContext'
import { useAuth } from './useAuth'
import { QK } from '../lib/queryKeys'

export interface QuoteWithBook {
  id: string
  user_id: string
  book_id: string
  text: string
  page: number | null
  date: string
  created_at: string
  book_title?: string | null
  book_author?: string | null
}

/**
 * Fetch quotes from Dexie. If bookId is provided, only quotes for that book are returned.
 */
export function useQuotesQuery(bookId?: string | null) {
  const db = useDb()
  const { user } = useAuth()
  return useQuery<QuoteWithBook[]>({
    queryKey: QK.quotes(user?.id ?? '', bookId),
    enabled: !!user,
    staleTime: 30_000,
    queryFn: async () => {
      // created_at is not a Dexie index on quotes — fetch, filter tombstones, then sort in memory
      const rawQuotes = bookId
        ? await db.quotes.where('book_id').equals(bookId).toArray()
        : await db.quotes.toArray()

      const localQuotes = rawQuotes
        .filter(q => !(q as { deleted_at?: string | null }).deleted_at)
        .sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''))

      const bookIds = [...new Set(localQuotes.map(q => q.book_id))]
      const books = await db.books.bulkGet(bookIds)
      const bookMap = Object.fromEntries(books.filter(Boolean).map(b => [b!.id, b!]))

      return localQuotes.map(q => ({
        ...q,
        book_title: bookMap[q.book_id]?.title ?? null,
        book_author: bookMap[q.book_id]?.author ?? null,
      }))
    },
  })
}
