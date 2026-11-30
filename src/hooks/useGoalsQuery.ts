import { useQuery } from '@tanstack/react-query'
import { useDb } from '../db/DbContext'
import { useAuth } from './useAuth'
import { queryClient } from '../lib/queryClient'
import { QK } from '../lib/queryKeys'
import type { Goal } from '../db/schema'
import { enqueueOutboxItem } from '../lib/sync'
import { differenceInDays } from 'date-fns'

const AUTO_ARCHIVE_DAYS = 30

/** Silently move stale active goals to "archived" state. */
async function autoArchiveStaleGoals(db: ReturnType<typeof useDb>, goals: Goal[]) {
  const now = new Date()
  const stale = goals.filter(
    g =>
      !g.deleted_at &&
      g.state === 'active' &&
      !g.is_completed &&
      g.updated_at &&
      differenceInDays(now, new Date(g.updated_at)) >= AUTO_ARCHIVE_DAYS
  )
  if (stale.length === 0) return
  const nowIso = now.toISOString()
  await db.transaction('rw', [db.goals, db.outbox], async () => {
    for (const g of stale) {
      await db.goals.update(g.id, { state: 'archived', updated_at: nowIso })
      const updated = await db.goals.get(g.id)
      if (updated) {
        await enqueueOutboxItem(
          db,
          'goals',
          'update',
          g.id,
          updated as unknown as Record<string, unknown>,
          g.updated_at || null
        )
      }
    }
  })
  queryClient.invalidateQueries({ queryKey: QK.goalsAll() })
}

export function useGoalsQuery(state = 'active') {
  const db = useDb()
  const { user } = useAuth()
  return useQuery({
    queryKey: QK.goals(state, user?.id ?? ''),
    enabled: !!user,
    staleTime: 30_000,
    queryFn: async () => {
      const local = (await db.goals.where('state').equals(state).toArray()).filter(
        g => !g.deleted_at
      )
      // Auto-archive stale active goals (client-side, runs on every load)
      if (state === 'active') {
        await autoArchiveStaleGoals(db, local as Goal[])
      }
      const refreshed = (await db.goals.where('state').equals(state).toArray()).filter(
        g => !g.deleted_at
      )
      return refreshed as Goal[]
    },
  })
}

export function useGoalQuery(id: string) {
  const db = useDb()
  const { user } = useAuth()
  return useQuery({
    queryKey: QK.goal(id, user?.id ?? ''),
    enabled: !!user && !!id,
    staleTime: 30_000,
    queryFn: async () => {
      const local = await db.goals.get(id)
      if (!local || local.deleted_at) return null
      return local
    },
  })
}

export function useHabitLogsQuery(goalId?: string) {
  const db = useDb()
  const { user } = useAuth()
  return useQuery({
    queryKey: QK.habitLogs(goalId, user?.id ?? ''),
    enabled: !!user,
    staleTime: 30_000,
    queryFn: async () => {
      const local = goalId
        ? await db.habit_logs.where('goal_id').equals(goalId).reverse().toArray()
        : await db.habit_logs.where('user_id').equals(user!.id).reverse().toArray()
      return local.filter(l => !(l as { deleted_at?: string | null }).deleted_at)
    },
  })
}

export function useMilestonesQuery(goalId?: string) {
  const db = useDb()
  const { user } = useAuth()
  return useQuery({
    queryKey: QK.milestones(goalId, user?.id ?? ''),
    enabled: !!user,
    staleTime: 30_000,
    queryFn: async () => {
      const local = goalId
        ? await db.milestones.where('goal_id').equals(goalId).toArray()
        : await db.milestones.where('user_id').equals(user!.id).toArray()
      return local.filter(m => !(m as { deleted_at?: string | null }).deleted_at)
    },
  })
}
