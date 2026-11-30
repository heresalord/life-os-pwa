import { useQuery } from '@tanstack/react-query'
import { useDb } from '../db/DbContext'
import { useAuth } from './useAuth'
import { QK } from '../lib/queryKeys'

export function useNotesQuery(date?: string) {
  const db = useDb()
  const { user } = useAuth()
  return useQuery({
    queryKey: QK.notes(date, user?.id ?? ''),
    enabled: !!user,
    staleTime: 30_000,
    refetchOnWindowFocus: true,
    queryFn: async () => {
      // updated_at is not a Dexie index — always fetch all, filter out soft-deleted, and sort in JS
      const all = await (date
        ? db.notes.where('date').equals(date).toArray()
        : db.notes.toArray())
      return all
        .filter(n => !(n as { deleted_at?: string | null }).deleted_at)
        .sort((a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime())
    },
  })
}
