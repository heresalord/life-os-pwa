import { useQuery } from '@tanstack/react-query'
import { useDb } from '../db/DbContext'
import { useAuth } from './useAuth'
import { QK } from '../lib/queryKeys'

export function useBooksQuery() {
  const db = useDb()
  const { user } = useAuth()
  return useQuery({
    queryKey: QK.books(user?.id ?? ''),
    enabled: !!user,
    staleTime: 30_000,
    queryFn: async () => {
      // created_at is not a Dexie index on books — filter tombstones & sort in memory
      const all = await db.books.toArray()
      return all
        .filter(b => !(b as { deleted_at?: string | null }).deleted_at)
        .sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''))
    },
  })
}

export function useBookQuery(id: string) {
  const db = useDb()
  const { user } = useAuth()
  return useQuery({
    queryKey: QK.book(id, user?.id ?? ''),
    enabled: !!user && !!id,
    staleTime: 30_000,
    queryFn: async () => {
      const local = await db.books.get(id)
      if (!local || (local as { deleted_at?: string | null }).deleted_at) return null
      return local
    },
  })
}
