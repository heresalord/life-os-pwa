import { useQuery } from '@tanstack/react-query'
import { useAuth } from './useAuth'
import { QK } from '../lib/queryKeys'
import { selectRows, table, throwIfError } from '../lib/online'
import type { Project } from '../types/models'

/**
 * Projects the user owns plus projects shared with them (shared_items
 * accepted). RLS is the real gate; the explicit filters keep the query
 * narrow and make the sharing rule visible.
 */
export function useProjectsQuery() {
  const { user } = useAuth()
  return useQuery({
    queryKey: QK.projects(user?.id ?? ''),
    enabled: !!user,
    staleTime: 30_000,
    queryFn: async () => {
      const owned = await selectRows<Project>('projects', user!.id, q =>
        q.order('created_at', { ascending: true }),
      )
      const { data: shares, error } = await table('shared_items')
        .select('item_id')
        .eq('shared_with_id', user!.id)
        .eq('item_type', 'project')
        .eq('status', 'accepted')
      throwIfError(error)
      const sharedIds = ((shares ?? []) as { item_id: string }[])
        .map(s => s.item_id)
        .filter(id => !owned.some(p => p.id === id))
      if (sharedIds.length === 0) return owned
      const { data: shared, error: sharedError } = await table('projects')
        .select('*')
        .in('id', sharedIds)
        .is('deleted_at', null)
        .order('created_at', { ascending: true })
      throwIfError(sharedError)
      return [...owned, ...((shared ?? []) as Project[])]
    },
  })
}
