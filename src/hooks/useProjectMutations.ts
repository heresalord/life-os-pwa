import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useDb } from '../db/DbContext'
import { enqueueOutboxItem } from '../lib/sync'
import { useAuth } from './useAuth'
import { QK } from '../lib/queryKeys'

type AnyItem = { id: string; [key: string]: unknown }

export function useProjectMutations() {
  const db = useDb()
  const { user } = useAuth()
  const qc = useQueryClient()
  const queryKey = QK.projects(user?.id ?? '')
  const invalidate = () => qc.invalidateQueries({ queryKey: QK.projects(user?.id ?? '') })

  const addProject = useMutation({
    mutationFn: async (payload: {
      name: string
      color?: string | null
      description?: string | null
    }) => {
      if (!user) return
      const now = new Date().toISOString()
      const project = {
        id: crypto.randomUUID(),
        user_id: user.id,
        name: payload.name,
        color: payload.color ?? null,
        description: payload.description ?? null,
        archived: false,
        created_at: now,
        updated_at: now,
      }
      await db.transaction('rw', [db.projects, db.outbox], async () => {
        await db.projects.add(project as Parameters<typeof db.projects.add>[0])
        await enqueueOutboxItem(db, 'projects', 'insert', project.id, project, null)
      })
      return project
    },
    onMutate: async (payload) => {
      await qc.cancelQueries({ queryKey })
      const previous = qc.getQueryData<AnyItem[]>(queryKey)
      const optimistic: AnyItem = {
        id: `opt-${Date.now()}`,
        user_id: user?.id,
        name: payload.name,
        color: payload.color ?? null,
        description: payload.description ?? null,
        archived: false,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      }
      qc.setQueryData<AnyItem[]>(queryKey, old => [...(old ?? []), optimistic])
      return { previous }
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.previous !== undefined) qc.setQueryData(queryKey, ctx.previous)
    },
    onSettled: () => invalidate(),
  })

  const updateProject = useMutation({
    mutationFn: async ({ id, updates }: { id: string; updates: Record<string, unknown> }) => {
      const now = new Date().toISOString()
      await db.transaction('rw', [db.projects, db.outbox], async () => {
        const existing = await db.projects.get(id)
        await db.projects.update(id, { ...updates, updated_at: now })
        const updated = await db.projects.get(id)
        if (updated) {
          await enqueueOutboxItem(
            db,
            'projects',
            'update',
            id,
            updated as unknown as Record<string, unknown>,
            existing?.updated_at || null
          )
        }
      })
    },
    onMutate: async ({ id, updates }) => {
      await qc.cancelQueries({ queryKey })
      const previous = qc.getQueryData<AnyItem[]>(queryKey)
      qc.setQueryData<AnyItem[]>(queryKey, old =>
        (old ?? []).map(p =>
          p.id === id ? { ...p, ...updates, updated_at: new Date().toISOString() } : p
        )
      )
      return { previous }
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.previous !== undefined) qc.setQueryData(queryKey, ctx.previous)
    },
    onSettled: () => invalidate(),
  })

  const deleteProject = useMutation({
    mutationFn: async (id: string) => {
      const now = new Date().toISOString()
      await db.transaction('rw', [db.projects, db.tasks, db.goals, db.outbox], async () => {
        await db.projects.delete(id)
        await enqueueOutboxItem(db, 'projects', 'delete', id, {
          id,
          deleted_at: now,
          updated_at: now,
        })

        // Cascade set null project_id on linked tasks
        const linkedTasks = await db.tasks.where('project_id').equals(id).toArray()
        for (const task of linkedTasks) {
          await db.tasks.update(task.id, { project_id: null, updated_at: now })
          const updatedTask = await db.tasks.get(task.id)
          if (updatedTask) {
            await enqueueOutboxItem(
              db,
              'tasks',
              'update',
              task.id,
              updatedTask as unknown as Record<string, unknown>,
              task.updated_at || null
            )
          }
        }

        // Cascade set null project_id on linked goals
        const linkedGoals = await db.goals.where('project_id').equals(id).toArray()
        for (const goal of linkedGoals) {
          await db.goals.update(goal.id, { project_id: null, updated_at: now })
          const updatedGoal = await db.goals.get(goal.id)
          if (updatedGoal) {
            await enqueueOutboxItem(
              db,
              'goals',
              'update',
              goal.id,
              updatedGoal as unknown as Record<string, unknown>,
              goal.updated_at || null
            )
          }
        }
      })
    },
    onMutate: async (id) => {
      await qc.cancelQueries({ queryKey })
      const previous = qc.getQueryData<AnyItem[]>(queryKey)
      qc.setQueryData<AnyItem[]>(queryKey, old => (old ?? []).filter(p => p.id !== id))
      return { previous }
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.previous !== undefined) qc.setQueryData(queryKey, ctx.previous)
    },
    onSettled: () => {
      invalidate()
      qc.invalidateQueries({ queryKey: QK.tasksAll() })
      qc.invalidateQueries({ queryKey: QK.goalsAll() })
    },
  })

  return { addProject, updateProject, deleteProject }
}
