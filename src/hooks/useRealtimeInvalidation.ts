import { useEffect } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { supabase } from '../lib/supabase'
import { useAuth } from './useAuth'

/**
 * Realtime → React Query invalidation.
 *
 * One channel per signed-in user subscribes to the user's rows across the
 * domain tables and invalidates the matching query prefixes, so changes
 * from another device (or an MCP agent) appear without a manual refresh.
 * The channel is torn down on sign-out/account switch, and every query
 * key is user-scoped, so nothing leaks across accounts.
 */
const TABLE_QUERY_PREFIXES: Record<string, string[]> = {
  tasks: ['tasks'],
  notes: ['notes', 'trash'],
  inbox_items: ['inbox_items'],
  agenda_blocks: ['agenda_blocks'],
  daily_records: ['daily_records', 'daily_records_range'],
  transactions: ['transactions', 'transactions_range'],
  wallets: ['wallets'],
  budgets: ['budgets'],
  savings_goals: ['savings_goals'],
  debts: ['debts'],
  goals: ['goals', 'goal'],
  goal_events: ['goal_events'],
  habit_logs: ['habit_logs'],
  milestones: ['milestones'],
  books: ['books', 'book'],
  quotes: ['quotes'],
  reading_goals: ['reading_goals'],
  projects: ['projects'],
  recurring_tasks: ['recurring_tasks', 'tasks'],
  user_settings: ['user_settings'],
}

export function useRealtimeInvalidation() {
  const { user } = useAuth()
  const qc = useQueryClient()

  useEffect(() => {
    if (!user) return
    let channel = supabase.channel(`kairo-realtime:${user.id}`)
    for (const [tableName, prefixes] of Object.entries(TABLE_QUERY_PREFIXES)) {
      channel = channel.on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: tableName,
          filter: `user_id=eq.${user.id}`,
        },
        () => {
          for (const prefix of prefixes) {
            void qc.invalidateQueries({ queryKey: [prefix] })
          }
        },
      )
    }
    channel.subscribe()
    return () => {
      void supabase.removeChannel(channel)
    }
  }, [user, qc])
}
