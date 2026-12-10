import { useQuery } from '@tanstack/react-query'
import { useAuth } from './useAuth'
import { QK } from '../lib/queryKeys'
import { selectRows } from '../lib/online'
import type { Note } from '../types/models'

export function useNotesQuery(date?: string) {
  const { user } = useAuth()
  return useQuery({
    queryKey: QK.notes(date, user?.id ?? ''),
    enabled: !!user,
    staleTime: 30_000,
    queryFn: async () =>
      selectRows<Note>('notes', user!.id, q => {
        let query = q.order('updated_at', { ascending: false })
        if (date) query = query.eq('date', date)
        return query
      }),
  })
}
