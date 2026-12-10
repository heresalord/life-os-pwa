import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useAuth } from './useAuth'
import { refreshDayScore } from '../lib/scoreUtils'
import { QK } from '../lib/queryKeys'
import { hapticMedium, hapticSuccess } from '../lib/haptics'
import { insertRow, selectRow, softDeleteRow, updateRow } from '../lib/online'
import type { Task } from '../types/models'

type AnyTask = { id: string; [key: string]: unknown }
type KanbanStatus = 'backlog' | 'todo' | 'in_progress' | 'done'

export interface AddTaskPayload {
  title: string
  priority?: number | null
  date: string
  due_date?: string | null
  description?: string | null
  kanban_status?: KanbanStatus
  tags?: string[]
  subtasks?: { id: string; title: string; completed: boolean }[]
  time_block_start?: string | null
  time_block_end?: string | null
  project_id?: string | null
}

export function useTaskMutations(date: string) {
  const { user } = useAuth()
  const qc = useQueryClient()

  const queryKey = QK.tasks(date, user?.id ?? '')
  const invalidate = () => qc.invalidateQueries({ queryKey: QK.tasksAll() })

  const addTask = useMutation({
    mutationFn: async (payload: AddTaskPayload) => {
      if (!user) throw new Error('User not authenticated')
      const now = new Date().toISOString()
      const task = await insertRow<Task>('tasks', {
        id: crypto.randomUUID(),
        user_id: user.id,
        date: payload.date,
        title: payload.title,
        completed: false,
        skipped: false,
        priority: payload.priority ?? null,
        completed_at: null,
        skipped_at: null,
        carried_from: null,
        from_inbox_id: null,
        due_date: payload.due_date ?? null,
        description: payload.description ?? null,
        tags: payload.tags ?? [],
        subtasks: payload.subtasks ?? [],
        kanban_status: payload.kanban_status ?? 'todo',
        project_id: payload.project_id ?? null,
        time_block_start: payload.time_block_start ?? null,
        time_block_end: payload.time_block_end ?? null,
        deleted_at: null,
        created_at: now,
        updated_at: now,
      })
      await refreshDayScore(user.id, task.date)
      void hapticMedium()
      return task
    },
    onMutate: async (payload) => {
      await qc.cancelQueries({ queryKey })
      const previous = qc.getQueryData<AnyTask[]>(queryKey)
      const optimistic: AnyTask = {
        id: `opt-${Date.now()}`,
        user_id: user?.id,
        date: payload.date,
        title: payload.title,
        completed: false,
        skipped: false,
        priority: payload.priority ?? null,
        completed_at: null,
        skipped_at: null,
        carried_from: null,
        from_inbox_id: null,
        due_date: payload.due_date ?? null,
        description: payload.description ?? null,
        tags: payload.tags ?? [],
        subtasks: payload.subtasks ?? [],
        kanban_status: payload.kanban_status ?? 'todo',
        project_id: payload.project_id ?? null,
        time_block_start: payload.time_block_start ?? null,
        time_block_end: payload.time_block_end ?? null,
        created_at: new Date().toISOString(),
      }
      qc.setQueryData<AnyTask[]>(queryKey, old => [...(old ?? []), optimistic])
      return { previous }
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.previous !== undefined) qc.setQueryData(queryKey, ctx.previous)
    },
    onSettled: () => invalidate(),
  })

  const updateTask = useMutation({
    mutationFn: async ({ id, updates }: { id: string; updates: Record<string, unknown> }) => {
      const updated = await updateRow<Task>('tasks', id, updates)
      if (user) {
        await refreshDayScore(user.id, updated.date)
        if (updates.completed === true) void hapticSuccess()
        else void hapticMedium()
      }
      return updated
    },
    onMutate: async ({ id, updates }) => {
      await qc.cancelQueries({ queryKey: QK.tasksAll() })
      const previous = qc.getQueryData<AnyTask[]>(queryKey)
      qc.setQueriesData<AnyTask[]>(
        { queryKey: QK.tasksAll() },
        old => (old ?? []).map(t => (t.id === id ? { ...t, ...updates } : t))
      )
      return { previous }
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.previous !== undefined) qc.setQueryData(queryKey, ctx.previous)
    },
    onSettled: () => invalidate(),
  })

  const deleteTask = useMutation({
    mutationFn: async (id: string) => {
      const task = await selectRow<Task>('tasks', id, { includeDeleted: true })
      await softDeleteRow('tasks', id)
      void hapticMedium()
      if (task && user) await refreshDayScore(user.id, task.date)
    },
    onMutate: async (id) => {
      await qc.cancelQueries({ queryKey: QK.tasksAll() })
      const previous = qc.getQueryData<AnyTask[]>(queryKey)
      qc.setQueriesData<AnyTask[]>(
        { queryKey: QK.tasksAll() },
        old => (old ?? []).filter(t => t.id !== id)
      )
      return { previous }
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.previous !== undefined) qc.setQueryData(queryKey, ctx.previous)
    },
    onSettled: () => invalidate(),
  })

  return { addTask, updateTask, deleteTask }
}
