import { useMutation, useQueryClient } from '@tanstack/react-query'
import { insertRow, softDeleteRow, updateRow, updateRowsWhere } from '../lib/online'
import type { Project } from '../types/models'
import { useAuth } from './useAuth'
import { QK } from '../lib/queryKeys'

type AnyItem = { id: string; [key: string]: unknown }

export function useProjectMutations() {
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
      if (!user) throw new Error('User not authenticated')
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
      return insertRow<Project>('projects', { ...project, deleted_at: null })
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
      await updateRow('projects', id, updates)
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
      await softDeleteRow('projects', id)
      // Cascade: unlink tasks and goals from the deleted project.
      await updateRowsWhere('tasks', 'project_id', id, { project_id: null })
      await updateRowsWhere('goals', 'project_id', id, { project_id: null })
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
