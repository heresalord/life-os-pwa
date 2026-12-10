import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useAuth } from './useAuth'
import { QK } from '../lib/queryKeys'
import { hapticMedium } from '../lib/haptics'
import { insertRow, softDeleteRow, updateRow } from '../lib/online'
import type { InboxItem } from '../types/models'

type AnyItem = { id: string; [key: string]: unknown }

export function useInboxMutations() {
  const { user } = useAuth()
  const qc = useQueryClient()

  const queryKey = QK.inbox(false, user?.id ?? '')
  const invalidate = () => {
    qc.invalidateQueries({ queryKey: QK.inboxAll() })
    qc.invalidateQueries({ queryKey: QK.tasksAll() })
  }

  const addItem = useMutation({
    mutationFn: async (text: string) => {
      if (!user) throw new Error('User not authenticated')
      const now = new Date().toISOString()
      const item = await insertRow<InboxItem>('inbox_items', {
        id: crypto.randomUUID(),
        user_id: user.id,
        text,
        type: 'todo',
        processed: false,
        processed_at: null,
        processed_to: null,
        archived_at: null,
        captured_at: now,
        deleted_at: null,
        updated_at: now,
      })
      void hapticMedium()
      return item
    },
    onMutate: async (text) => {
      await qc.cancelQueries({ queryKey })
      const previous = qc.getQueryData<AnyItem[]>(queryKey)
      const optimistic: AnyItem = {
        id: `opt-${Date.now()}`,
        user_id: user?.id,
        text,
        type: 'todo',
        processed: false,
        processed_at: null,
        processed_to: null,
        archived_at: null,
        captured_at: new Date().toISOString(),
      }
      qc.setQueryData<AnyItem[]>(queryKey, old => [optimistic, ...(old ?? [])])
      return { previous }
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.previous !== undefined) qc.setQueryData(queryKey, ctx.previous)
    },
    onSettled: () => qc.invalidateQueries({ queryKey: QK.inboxAll() }),
  })

  const processItem = useMutation({
    mutationFn: async ({
      id,
      updates,
      target,
    }: {
      id: string
      updates: Record<string, unknown>
      target?: { type: 'task'; title: string; priority: number | null; date: string }
    }) => {
      if (!user) throw new Error('User not authenticated')
      const now = new Date().toISOString()
      await updateRow('inbox_items', id, updates)
      if (target?.type === 'task') {
        await insertRow('tasks', {
          id: crypto.randomUUID(),
          user_id: user.id,
          date: target.date,
          title: target.title,
          completed: false,
          skipped: false,
          priority: target.priority,
          completed_at: null,
          skipped_at: null,
          carried_from: null,
          from_inbox_id: id,
          due_date: null,
          description: null,
          tags: [],
          subtasks: [],
          kanban_status: 'todo',
          project_id: null,
          time_block_start: null,
          time_block_end: null,
          deleted_at: null,
          created_at: now,
          updated_at: now,
        })
      }
      void hapticMedium()
    },
    onMutate: async ({ id, updates }) => {
      await qc.cancelQueries({ queryKey })
      const previous = qc.getQueryData<AnyItem[]>(queryKey)
      qc.setQueryData<AnyItem[]>(queryKey, old =>
        (old ?? []).map(item => (item.id === id ? { ...item, ...updates } : item))
      )
      return { previous }
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.previous !== undefined) qc.setQueryData(queryKey, ctx.previous)
    },
    onSettled: () => invalidate(),
  })

  const deleteItem = useMutation({
    mutationFn: async (id: string) => {
      await softDeleteRow('inbox_items', id)
      void hapticMedium()
    },
    onMutate: async (id) => {
      await qc.cancelQueries({ queryKey })
      const previous = qc.getQueryData<AnyItem[]>(queryKey)
      qc.setQueryData<AnyItem[]>(queryKey, old => (old ?? []).filter(item => item.id !== id))
      return { previous }
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.previous !== undefined) qc.setQueryData(queryKey, ctx.previous)
    },
    onSettled: () => qc.invalidateQueries({ queryKey: QK.inboxAll() }),
  })

  return { addItem, processItem, deleteItem }
}
