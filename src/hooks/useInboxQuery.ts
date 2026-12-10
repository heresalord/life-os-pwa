import { useQuery } from '@tanstack/react-query'
import { useAuth } from './useAuth'
import { QK } from '../lib/queryKeys'
import { selectRows } from '../lib/online'
import type { InboxItem } from '../types/models'

export function useInboxQuery(processedOnly = false) {
  const { user } = useAuth()
  return useQuery({
    queryKey: QK.inbox(processedOnly, user?.id ?? ''),
    enabled: !!user,
    staleTime: 30_000,
    queryFn: async () =>
      selectRows<InboxItem>('inbox_items', user!.id, q =>
        q.eq('processed', processedOnly).order('captured_at', { ascending: false }),
      ),
  })
}
