import { useQuery } from '@tanstack/react-query'
import { useAuth } from './useAuth'
import { QK } from '../lib/queryKeys'
import { selectRows } from '../lib/online'
import type { Book, Quote } from '../types/models'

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

export function useQuotesQuery(bookId?: string | null) {
  const { user } = useAuth()
  return useQuery<QuoteWithBook[]>({
    queryKey: QK.quotes(user?.id ?? '', bookId),
    enabled: !!user,
    staleTime: 30_000,
    queryFn: async () => {
      const quotes = await selectRows<Quote>('quotes', user!.id, q => {
        let query = q.order('created_at', { ascending: false })
        if (bookId) query = query.eq('book_id', bookId)
        return query
      })
      const bookIds = [...new Set(quotes.map(q => q.book_id))]
      const books = bookIds.length
        ? await selectRows<Book>('books', user!.id, q => q.in('id', bookIds), {
            includeDeleted: true,
          })
        : []
      const bookMap = Object.fromEntries(books.map(b => [b.id, b]))
      return quotes.map(q => ({
        ...q,
        book_title: bookMap[q.book_id]?.title ?? null,
        book_author: bookMap[q.book_id]?.author ?? null,
      }))
    },
  })
}
