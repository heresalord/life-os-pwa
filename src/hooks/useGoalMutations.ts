import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useDb } from '../db/DbContext'
import { enqueueOutboxItem } from '../lib/sync'
import { useAuth } from './useAuth'
import { subDays, format } from 'date-fns'
import { QK } from '../lib/queryKeys'
import { hapticSuccess, hapticMedium } from '../lib/haptics'

type AnyItem = { id: string; [key: string]: unknown }

function calculateStreak(
  logs: { date: string; value: number }[],
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  schedule: any,
  todayStr: string = format(new Date(), 'yyyy-MM-dd')
) {
  const checkedDates = new Set(logs.filter(l => l.value === 1).map(l => l.date))

  if (checkedDates.size === 0) {
    return { streak: 0, lastCheckin: null }
  }

  let freq = 'daily'
  let days: number[] = []
  if (schedule && typeof schedule === 'object') {
    freq = schedule.frequency || 'daily'
    days = Array.isArray(schedule.days) ? schedule.days : []
  }

  const parseDate = (dStr: string) => new Date(dStr + 'T12:00:00')
  const baseToday = parseDate(todayStr)
  const yesterdayStr = format(subDays(baseToday, 1), 'yyyy-MM-dd')

  let streak = 0
  let lastCheckin: string | null = null

  const isScheduled = (d: Date) => {
    if (freq === 'weekly') {
      if (days.length === 0) return true
      return days.includes(d.getDay())
    }
    if (days.length === 0) return true
    return days.includes(d.getDay())
  }

  const todayChecked = checkedDates.has(todayStr)

  if (todayChecked) {
    streak = 1
    lastCheckin = todayStr
  }

  let curr = subDays(baseToday, 1)

  for (let i = 0; i < 365; i++) {
    const currStr = format(curr, 'yyyy-MM-dd')
    const scheduled = isScheduled(curr)

    if (scheduled) {
      if (checkedDates.has(currStr)) {
        if (!lastCheckin) lastCheckin = currStr
        streak++
      } else {
        break
      }
    }
    curr = subDays(curr, 1)
  }

  if (streak === 0 && checkedDates.has(yesterdayStr)) {
    let tempStreak = 0
    let tempCurr = subDays(baseToday, 1)
    for (let i = 0; i < 365; i++) {
      const currStr = format(tempCurr, 'yyyy-MM-dd')
      const scheduled = isScheduled(tempCurr)
      if (scheduled) {
        if (checkedDates.has(currStr)) {
          if (!lastCheckin) lastCheckin = currStr
          tempStreak++
        } else {
          break
        }
      }
      tempCurr = subDays(tempCurr, 1)
    }
    streak = tempStreak
  }

  return { streak, lastCheckin }
}

export function useGoalMutations() {
  const db = useDb()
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
      if (!user) return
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
      await db.transaction('rw', [db.goals, db.outbox], async () => {
        await db.goals.add(goal as Parameters<typeof db.goals.add>[0])
        await enqueueOutboxItem(db, 'goals', 'insert', goal.id, goal, null)
      })
      return goal
    },
    onMutate: async (payload) => {
      await qc.cancelQueries({ queryKey: activeKey })
      const previous = qc.getQueryData<AnyItem[]>(activeKey)
      const optimistic: AnyItem = {
        id: `opt-${Date.now()}`,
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
      const now = new Date().toISOString()
      await db.transaction('rw', [db.goals, db.outbox], async () => {
        const existing = await db.goals.get(id)
        await db.goals.update(id, { ...updates, updated_at: now })
        const updated = await db.goals.get(id)
        if (updated) {
          await enqueueOutboxItem(
            db,
            'goals',
            'update',
            id,
            updated as unknown as Record<string, unknown>,
            existing?.updated_at || null
          )
        }
      })
      qc.invalidateQueries({ queryKey: ['goal', id] })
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
      const now = new Date().toISOString()
      await db.transaction('rw', [db.goals, db.outbox], async () => {
        await db.goals.delete(id)
        await enqueueOutboxItem(db, 'goals', 'delete', id, {
          id,
          deleted_at: now,
          updated_at: now,
        })
      })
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
      if (!user) return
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
      await db.transaction('rw', [db.goal_events, db.goals, db.outbox], async () => {
        await db.goal_events.add(event as Parameters<typeof db.goal_events.add>[0])
        await enqueueOutboxItem(db, 'goal_events', 'insert', event.id, event, null)

        const existingGoal = await db.goals.get(payload.goal_id)
        await db.goals.update(payload.goal_id, { updated_at: now })
        const updatedGoal = await db.goals.get(payload.goal_id)
        if (updatedGoal) {
          await enqueueOutboxItem(
            db,
            'goals',
            'update',
            updatedGoal.id,
            updatedGoal as unknown as Record<string, unknown>,
            existingGoal?.updated_at || null
          )
        }
      })
      return event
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
      if (!user) return
      const now = new Date().toISOString()
      let createdLog: Record<string, unknown> | undefined

      await db.transaction('rw', [db.habit_logs, db.goals, db.outbox], async () => {
        const existing = await db.habit_logs
          .where({ goal_id: payload.goal_id, date: payload.date })
          .first()
        const log = {
          id: existing?.id ?? crypto.randomUUID(),
          user_id: user.id,
          goal_id: payload.goal_id,
          date: payload.date,
          value: payload.value,
          note: payload.note ?? null,
          created_at: existing?.created_at ?? now,
          updated_at: now,
        }
        await db.habit_logs.put(log)
        await enqueueOutboxItem(
          db,
          'habit_logs',
          existing ? 'update' : 'insert',
          log.id,
          log,
          existing?.updated_at || null
        )
        createdLog = log

        const logs = await db.habit_logs.where('goal_id').equals(payload.goal_id).toArray()
        const goal = await db.goals.get(payload.goal_id)
        if (goal) {
          const { streak, lastCheckin } = calculateStreak(
            logs,
            goal.habit_schedule,
            format(new Date(), 'yyyy-MM-dd')
          )
          await db.goals.update(payload.goal_id, {
            habit_streak: streak,
            last_checkin: lastCheckin,
            updated_at: now,
          })
          const updatedGoal = await db.goals.get(payload.goal_id)
          if (updatedGoal) {
            await enqueueOutboxItem(
              db,
              'goals',
              'update',
              updatedGoal.id,
              updatedGoal as unknown as Record<string, unknown>,
              goal.updated_at || null
            )
          }
        }
      })

      void hapticSuccess()
      return createdLog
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
        id: `opt-${Date.now()}`,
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
            g.habit_schedule,
            format(new Date(), 'yyyy-MM-dd')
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
      if (!user) return
      const now = new Date().toISOString()

      await db.transaction('rw', [db.habit_logs, db.goals, db.outbox], async () => {
        const existing = await db.habit_logs
          .where({ goal_id: payload.goal_id, date: payload.date })
          .toArray()
        for (const log of existing) {
          await db.habit_logs.delete(log.id)
          await enqueueOutboxItem(db, 'habit_logs', 'delete', log.id, {
            id: log.id,
            deleted_at: now,
            updated_at: now,
          })
        }

        const logs = await db.habit_logs.where('goal_id').equals(payload.goal_id).toArray()
        const goal = await db.goals.get(payload.goal_id)
        if (goal) {
          const { streak, lastCheckin } = calculateStreak(
            logs,
            goal.habit_schedule,
            format(new Date(), 'yyyy-MM-dd')
          )
          await db.goals.update(payload.goal_id, {
            habit_streak: streak,
            last_checkin: lastCheckin,
            updated_at: now,
          })
          const updatedGoal = await db.goals.get(payload.goal_id)
          if (updatedGoal) {
            await enqueueOutboxItem(
              db,
              'goals',
              'update',
              updatedGoal.id,
              updatedGoal as unknown as Record<string, unknown>,
              goal.updated_at || null
            )
          }
        }
      })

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
            g.habit_schedule,
            format(new Date(), 'yyyy-MM-dd')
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
      if (!user) return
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
      await db.transaction('rw', [db.milestones, db.outbox], async () => {
        await db.milestones.put(milestone)
        await enqueueOutboxItem(db, 'milestones', 'insert', milestone.id, milestone, null)
      })
      return milestone
    },
    onSettled: () => {
      invalidateMilestones()
      qc.invalidateQueries({ queryKey: QK.goalsDetailAll() })
    },
  })

  const toggleMilestone = useMutation({
    mutationFn: async (payload: { id: string; completed: boolean }) => {
      if (!user) return
      const now = new Date().toISOString()
      await db.transaction('rw', [db.milestones, db.goals, db.outbox], async () => {
        const existing = await db.milestones.get(payload.id)
        await db.milestones.update(payload.id, { completed: payload.completed, updated_at: now })
        const updated = await db.milestones.get(payload.id)
        if (updated) {
          await enqueueOutboxItem(
            db,
            'milestones',
            'update',
            payload.id,
            updated as unknown as Record<string, unknown>,
            existing?.updated_at || null
          )
          const existingGoal = await db.goals.get(updated.goal_id)
          await db.goals.update(updated.goal_id, { updated_at: now })
          const updatedGoal = await db.goals.get(updated.goal_id)
          if (updatedGoal) {
            await enqueueOutboxItem(
              db,
              'goals',
              'update',
              updatedGoal.id,
              updatedGoal as unknown as Record<string, unknown>,
              existingGoal?.updated_at || null
            )
          }
        }
      })
    },
    onSettled: () => {
      invalidateMilestones()
      invalidateGoals()
      qc.invalidateQueries({ queryKey: QK.goalsDetailAll() })
    },
  })

  const deleteMilestone = useMutation({
    mutationFn: async (id: string) => {
      const now = new Date().toISOString()
      await db.transaction('rw', [db.milestones, db.goals, db.outbox], async () => {
        const milestone = await db.milestones.get(id)
        if (!milestone) return
        await db.milestones.delete(id)
        await enqueueOutboxItem(db, 'milestones', 'delete', id, {
          id,
          deleted_at: now,
          updated_at: now,
        })
        const existingGoal = await db.goals.get(milestone.goal_id)
        await db.goals.update(milestone.goal_id, { updated_at: now })
        const updatedGoal = await db.goals.get(milestone.goal_id)
        if (updatedGoal) {
          await enqueueOutboxItem(
            db,
            'goals',
            'update',
            updatedGoal.id,
            updatedGoal as unknown as Record<string, unknown>,
            existingGoal?.updated_at || null
          )
        }
      })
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
