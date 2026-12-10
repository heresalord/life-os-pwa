import { useMutation, useQueryClient } from '@tanstack/react-query'
import {
  insertRow,
  selectRow,
  selectRows,
  softDeleteRow,
  table,
  throwIfError,
  updateRow,
  upsertRow,
} from '../lib/online'
import type { Goal, GoalEvent, HabitLog, Milestone } from '../types/models'
import { useAuth } from './useAuth'
import { QK } from '../lib/queryKeys'
import {
  calculateHabitStreak,
  type HabitScheduleLike,
} from '../lib/domainHelpers'
import { getUserLocalDate } from '../lib/dateUtils'
import { useAppStore } from '../store/useAppStore'
import { hapticSuccess, hapticMedium } from '../lib/haptics'

type AnyItem = { id: string; [key: string]: unknown }

// Streaks are always derived from habit logs (see calculateHabitStreak in
// domainHelpers); the denormalized habit_streak/last_checkin columns are a
// cache written from that derivation, never a source of truth.
const calculateStreak = calculateHabitStreak

export function useGoalMutations() {
  const { user } = useAuth()
  const qc = useQueryClient()

  const invalidateGoals = () => qc.invalidateQueries({ queryKey: QK.goalsAll() })
  const invalidateEvents = () => qc.invalidateQueries({ queryKey: QK.goalEventsAll() })
  const invalidateHabitLogs = () => qc.invalidateQueries({ queryKey: QK.habitLogsAll() })
  const invalidateMilestones = () => qc.invalidateQueries({ queryKey: QK.milestonesAll() })
  const activeKey = QK.goals('active', user?.id ?? '')

  const addGoal = useMutation({
    mutationFn: async (payload: {
      name: string
      target: number
      goal_type?: 'year' | 'general' | 'binary'
      measurement_type?: 'count' | 'currency' | 'time' | 'percentage' | 'binary'
      start_date?: string
      end_date?: string
      tracker_type?: 'target' | 'habit' | 'average' | 'project'
      category?: string
      habit_schedule?: { frequency: 'daily' | 'weekly'; days: number[] }
      project_id?: string | null
    }) => {
      if (!user) throw new Error('User not authenticated')
      const now = new Date().toISOString()
      const goal = {
        id: crypto.randomUUID(),
        user_id: user.id,
        name: payload.name,
        target: payload.target,
        goal_type: payload.goal_type ?? 'general',
        measurement_type: payload.measurement_type ?? 'count',
        start_date: payload.start_date ?? null,
        end_date: payload.end_date ?? null,
        state: 'active',
        is_completed: false,
        sub_goals: [],
        currency: null,
        tracker_type: payload.tracker_type ?? 'target',
        category: payload.category ?? null,
        habit_schedule: payload.habit_schedule ?? { frequency: 'daily', days: [] },
        habit_streak: 0,
        last_checkin: null,
        project_id: payload.project_id ?? null,
        created_at: now,
        updated_at: now,
      }
      return insertRow<Goal>('goals', { ...goal, deleted_at: null })
    },
    onMutate: async (payload) => {
      await qc.cancelQueries({ queryKey: activeKey })
      const previous = qc.getQueryData<AnyItem[]>(activeKey)
      const optimistic: AnyItem = {
        id: `opt-${crypto.randomUUID()}`,
        user_id: user?.id,
        name: payload.name,
        target: payload.target,
        goal_type: payload.goal_type ?? 'general',
        measurement_type: payload.measurement_type ?? 'count',
        start_date: payload.start_date ?? null,
        end_date: payload.end_date ?? null,
        state: 'active',
        is_completed: false,
        sub_goals: [],
        currency: null,
        tracker_type: payload.tracker_type ?? 'target',
        category: payload.category ?? null,
        habit_schedule: payload.habit_schedule ?? { frequency: 'daily', days: [] },
        habit_streak: 0,
        last_checkin: null,
        project_id: payload.project_id ?? null,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      }
      qc.setQueryData<AnyItem[]>(activeKey, old => [optimistic, ...(old ?? [])])
      return { previous }
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.previous !== undefined) qc.setQueryData(activeKey, ctx.previous)
    },
    onSettled: () => invalidateGoals(),
  })

  const updateGoal = useMutation({
    mutationFn: async ({ id, updates }: { id: string; updates: Record<string, unknown> }) => {
      const updated = await updateRow<Goal>('goals', id, updates)
      qc.invalidateQueries({ queryKey: ['goal', id] })
      return updated
    },
    onMutate: async ({ id, updates }) => {
      await qc.cancelQueries({ queryKey: activeKey })
      const previous = qc.getQueryData<AnyItem[]>(activeKey)
      qc.setQueryData<AnyItem[]>(activeKey, old =>
        (old ?? []).map(g =>
          g.id === id ? { ...g, ...updates, updated_at: new Date().toISOString() } : g
        )
      )
      return { previous }
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.previous !== undefined) qc.setQueryData(activeKey, ctx.previous)
    },
    onSettled: () => invalidateGoals(),
  })

  const deleteGoal = useMutation({
    mutationFn: async (id: string) => {
      await softDeleteRow('goals', id)
    },
    onMutate: async (id) => {
      await qc.cancelQueries({ queryKey: activeKey })
      const previous = qc.getQueryData<AnyItem[]>(activeKey)
      qc.setQueryData<AnyItem[]>(activeKey, old => (old ?? []).filter(g => g.id !== id))
      return { previous }
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.previous !== undefined) qc.setQueryData(activeKey, ctx.previous)
    },
    onSettled: () => invalidateGoals(),
  })

  const addEvent = useMutation({
    mutationFn: async (payload: {
      goal_id: string
      date: string
      value: number
      event_type?: 'add' | 'subtract'
      note?: string
    }) => {
      if (!user) throw new Error('User not authenticated')
      const now = new Date().toISOString()
      const event = {
        id: crypto.randomUUID(),
        user_id: user.id,
        goal_id: payload.goal_id,
        sub_goal_id: null,
        date: payload.date,
        value: payload.value,
        event_type: payload.event_type ?? 'add',
        note: payload.note ?? null,
        new_state: null,
        old_target: null,
        new_target: null,
        created_at: now,
        updated_at: now,
      }
      const inserted = await insertRow<GoalEvent>('goal_events', { ...event, deleted_at: null })
      await updateRow('goals', payload.goal_id, {})
      return inserted
    },
    onSettled: () => {
      invalidateEvents()
      invalidateGoals()
      qc.invalidateQueries({ queryKey: QK.goalsDetailAll() })
    },
  })

  const addHabitLog = useMutation({
    mutationFn: async (payload: {
      goal_id: string
      date: string
      value: number
      note?: string
    }) => {
      if (!user) throw new Error('User not authenticated')
      const now = new Date().toISOString()
      // Natural-key upsert on (goal_id, date): one live log per day.
      const log = await upsertRow<HabitLog>(
        'habit_logs',
        {
          user_id: user.id,
          goal_id: payload.goal_id,
          date: payload.date,
          value: payload.value,
          note: payload.note ?? null,
          deleted_at: null,
          updated_at: now,
        },
        'goal_id,date',
      )

      const [logs, goal] = await Promise.all([
        selectRows<HabitLog>('habit_logs', user.id, q => q.eq('goal_id', payload.goal_id)),
        selectRow<Goal>('goals', payload.goal_id),
      ])
      if (goal) {
        const { streak, lastCheckin } = calculateStreak(
          logs,
          goal.habit_schedule as HabitScheduleLike | null,
          getUserLocalDate(useAppStore.getState().timezone)
        )
        await updateRow('goals', payload.goal_id, {
          habit_streak: streak,
          last_checkin: lastCheckin,
        })
      }

      void hapticSuccess()
      return log as unknown as Record<string, unknown>
    },
    onMutate: async (payload) => {
      await qc.cancelQueries({ queryKey: activeKey })
      await qc.cancelQueries({ queryKey: QK.habitLogsAll() })

      const specificKey = QK.habitLogs(payload.goal_id, user?.id ?? '')
      const allLogsKey = QK.habitLogs(undefined, user?.id ?? '')

      const prevGoals = qc.getQueryData<AnyItem[]>(activeKey)
      const prevSpecificLogs = qc.getQueryData<AnyItem[]>(specificKey)
      const prevAllLogs = qc.getQueryData<AnyItem[]>(allLogsKey)

      const optLog = {
        id: `opt-${crypto.randomUUID()}`,
        user_id: user?.id,
        goal_id: payload.goal_id,
        date: payload.date,
        value: payload.value,
        note: payload.note ?? null,
        created_at: new Date().toISOString(),
      }

      if (prevSpecificLogs) {
        qc.setQueryData(specificKey, [
          ...prevSpecificLogs.filter(l => l.date !== payload.date),
          optLog,
        ])
      }
      if (prevAllLogs) {
        qc.setQueryData(allLogsKey, [
          ...prevAllLogs.filter(l => !(l.goal_id === payload.goal_id && l.date === payload.date)),
          optLog,
        ])
      }

      if (prevGoals) {
        const nextGoals = prevGoals.map(g => {
          if (g.id !== payload.goal_id) return g
          const currentGoalLogs =
            prevSpecificLogs ?? prevAllLogs?.filter(l => l.goal_id === g.id) ?? []
          const mergedLogs = [...currentGoalLogs.filter(l => l.date !== payload.date), optLog]
          const { streak, lastCheckin } = calculateStreak(
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            mergedLogs as any,
            g.habit_schedule as HabitScheduleLike | null,
            getUserLocalDate(useAppStore.getState().timezone)
          )
          return {
            ...g,
            habit_streak: streak,
            last_checkin: lastCheckin,
            updated_at: new Date().toISOString(),
          }
        })
        qc.setQueryData(activeKey, nextGoals)
      }

      return { prevGoals, prevSpecificLogs, prevAllLogs }
    },
    onError: (_err, vars, ctx) => {
      if (ctx?.prevGoals !== undefined) qc.setQueryData(activeKey, ctx.prevGoals)
      if (ctx?.prevSpecificLogs !== undefined)
        qc.setQueryData(QK.habitLogs(vars.goal_id, user?.id ?? ''), ctx.prevSpecificLogs)
      if (ctx?.prevAllLogs !== undefined)
        qc.setQueryData(QK.habitLogs(undefined, user?.id ?? ''), ctx.prevAllLogs)
    },
    onSettled: (_data, _err, vars) => {
      invalidateGoals()
      invalidateHabitLogs()
      qc.invalidateQueries({ queryKey: QK.goalsAll() })
      qc.invalidateQueries({ queryKey: QK.habitLogs(vars.goal_id, user?.id ?? '') })
      qc.invalidateQueries({ queryKey: QK.habitLogs(undefined, user?.id ?? '') })
      qc.invalidateQueries({ queryKey: ['goal', vars.goal_id] })
    },
  })

  const deleteHabitLog = useMutation({
    mutationFn: async (payload: { goal_id: string; date: string }) => {
      if (!user) throw new Error('User not authenticated')
      const now = new Date().toISOString()
      const { error } = await table('habit_logs')
        .update({ deleted_at: now, updated_at: now })
        .eq('user_id', user.id)
        .eq('goal_id', payload.goal_id)
        .eq('date', payload.date)
        .is('deleted_at', null)
      throwIfError(error)

      const [logs, goal] = await Promise.all([
        selectRows<HabitLog>('habit_logs', user.id, q => q.eq('goal_id', payload.goal_id)),
        selectRow<Goal>('goals', payload.goal_id),
      ])
      if (goal) {
        const { streak, lastCheckin } = calculateStreak(
          logs,
          goal.habit_schedule as HabitScheduleLike | null,
          getUserLocalDate(useAppStore.getState().timezone)
        )
        await updateRow('goals', payload.goal_id, {
          habit_streak: streak,
          last_checkin: lastCheckin,
        })
      }

      void hapticMedium()
    },
    onMutate: async (payload) => {
      await qc.cancelQueries({ queryKey: activeKey })
      await qc.cancelQueries({ queryKey: QK.habitLogsAll() })

      const specificKey = QK.habitLogs(payload.goal_id, user?.id ?? '')
      const allLogsKey = QK.habitLogs(undefined, user?.id ?? '')

      const prevGoals = qc.getQueryData<AnyItem[]>(activeKey)
      const prevSpecificLogs = qc.getQueryData<AnyItem[]>(specificKey)
      const prevAllLogs = qc.getQueryData<AnyItem[]>(allLogsKey)

      if (prevSpecificLogs) {
        qc.setQueryData(specificKey, prevSpecificLogs.filter(l => l.date !== payload.date))
      }
      if (prevAllLogs) {
        qc.setQueryData(
          allLogsKey,
          prevAllLogs.filter(l => !(l.goal_id === payload.goal_id && l.date === payload.date))
        )
      }

      if (prevGoals) {
        const nextGoals = prevGoals.map(g => {
          if (g.id !== payload.goal_id) return g
          const currentGoalLogs =
            prevSpecificLogs ?? prevAllLogs?.filter(l => l.goal_id === g.id) ?? []
          const mergedLogs = currentGoalLogs.filter(l => l.date !== payload.date)
          const { streak, lastCheckin } = calculateStreak(
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            mergedLogs as any,
            g.habit_schedule as HabitScheduleLike | null,
            getUserLocalDate(useAppStore.getState().timezone)
          )
          return {
            ...g,
            habit_streak: streak,
            last_checkin: lastCheckin,
            updated_at: new Date().toISOString(),
          }
        })
        qc.setQueryData(activeKey, nextGoals)
      }

      return { prevGoals, prevSpecificLogs, prevAllLogs }
    },
    onError: (_err, vars, ctx) => {
      if (ctx?.prevGoals !== undefined) qc.setQueryData(activeKey, ctx.prevGoals)
      if (ctx?.prevSpecificLogs !== undefined)
        qc.setQueryData(QK.habitLogs(vars.goal_id, user?.id ?? ''), ctx.prevSpecificLogs)
      if (ctx?.prevAllLogs !== undefined)
        qc.setQueryData(QK.habitLogs(undefined, user?.id ?? ''), ctx.prevAllLogs)
    },
    onSettled: (_data, _err, vars) => {
      invalidateGoals()
      invalidateHabitLogs()
      qc.invalidateQueries({ queryKey: QK.goalsAll() })
      qc.invalidateQueries({ queryKey: QK.habitLogs(vars.goal_id, user?.id ?? '') })
      qc.invalidateQueries({ queryKey: QK.habitLogs(undefined, user?.id ?? '') })
      qc.invalidateQueries({ queryKey: ['goal', vars.goal_id] })
    },
  })

  const addMilestone = useMutation({
    mutationFn: async (payload: { goal_id: string; title: string; due_date?: string }) => {
      if (!user) throw new Error('User not authenticated')
      const now = new Date().toISOString()
      const milestone = {
        id: crypto.randomUUID(),
        user_id: user.id,
        goal_id: payload.goal_id,
        title: payload.title,
        completed: false,
        due_date: payload.due_date ?? null,
        created_at: now,
        updated_at: now,
      }
      return insertRow<Milestone>('milestones', { ...milestone, deleted_at: null })
    },
    onSettled: () => {
      invalidateMilestones()
      qc.invalidateQueries({ queryKey: QK.goalsDetailAll() })
    },
  })

  const toggleMilestone = useMutation({
    mutationFn: async (payload: { id: string; completed: boolean }) => {
      if (!user) throw new Error('User not authenticated')
      const updated = await updateRow<Milestone>('milestones', payload.id, {
        completed: payload.completed,
      })
      await updateRow('goals', updated.goal_id, {})
      return updated
    },
    onSettled: () => {
      invalidateMilestones()
      invalidateGoals()
      qc.invalidateQueries({ queryKey: QK.goalsDetailAll() })
    },
  })

  const deleteMilestone = useMutation({
    mutationFn: async (id: string) => {
      const milestone = await selectRow<Milestone>('milestones', id)
      if (!milestone) return
      await softDeleteRow('milestones', id)
      await updateRow('goals', milestone.goal_id, {})
    },
    onSettled: () => {
      invalidateMilestones()
      invalidateGoals()
      qc.invalidateQueries({ queryKey: QK.goalsDetailAll() })
    },
  })

  return {
    addGoal,
    updateGoal,
    deleteGoal,
    addEvent,
    addHabitLog,
    deleteHabitLog,
    addMilestone,
    toggleMilestone,
    deleteMilestone,
  }
}
