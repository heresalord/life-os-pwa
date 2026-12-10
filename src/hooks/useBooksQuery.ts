import { useQuery } from '@tanstack/react-query'
import { useAuth } from './useAuth'
import { QK } from '../lib/queryKeys'
import { selectRow, selectRows } from '../lib/online'
import type { Book } from '../types/models'

export function useBooksQuery() {
  const { user } = useAuth()
  return useQuery({
    queryKey: QK.books(user?.id ?? ''),
    enabled: !!user,
    staleTime: 30_000,
    queryFn: async () =>
      selectRows<Book>('books', user!.id, q =>
        q.order('created_at', { ascending: false }),
      ),
  })
}

export function useBookQuery(id: string) {
  const { user } = useAuth()
  return useQuery({
    queryKey: QK.book(id, user?.id ?? ''),
    enabled: !!user && !!id,
    staleTime: 30_000,
    queryFn: async () => selectRow<Book>('books', id),
  })
}
