import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useDb } from '../db/DbContext'
import { enqueueOutboxItem } from '../lib/sync'
import { useAuth } from './useAuth'
import { QK } from '../lib/queryKeys'
import { hapticMedium } from '../lib/haptics'

type AnyItem = { id: string; [key: string]: unknown }

export function useInboxMutations() {
  const db = useDb()
  const { user } = useAuth()
  const qc = useQueryClient()

  const queryKey = QK.inbox(false, user?.id ?? '')
  const invalidate = () => {
    qc.invalidateQueries({ queryKey: QK.inboxAll() })
    qc.invalidateQueries({ queryKey: QK.tasksAll() })
  }

  const addItem = useMutation({
    mutationFn: async (text: string) => {
      if (!user) return
      const now = new Date().toISOString()
      const item = {
        id: crypto.randomUUID(),
        user_id: user.id,
        text,
        type: 'todo' as const,
        processed: false,
        processed_at: null,
        processed_to: null,
        archived_at: null,
        captured_at: now,
        updated_at: now,
      }
      await db.transaction('rw', [db.inbox_items, db.outbox], async () => {
        await db.inbox_items.add(item as Parameters<typeof db.inbox_items.add>[0])
        await enqueueOutboxItem(db, 'inbox_items', 'insert', item.id, item, null)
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
      if (!user) return
      const now = new Date().toISOString()
      await db.transaction('rw', [db.inbox_items, db.tasks, db.outbox], async () => {
        const existing = await db.inbox_items.get(id)
        await db.inbox_items.update(id, { ...updates, updated_at: now })
        const updated = await db.inbox_items.get(id)
        if (updated) {
          await enqueueOutboxItem(
            db,
            'inbox_items',
            'update',
            id,
            updated as unknown as Record<string, unknown>,
            existing?.updated_at || null
          )
        }

        if (target?.type === 'task') {
          const task = {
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
            created_at: now,
            updated_at: now,
          }
          await db.tasks.add(task as unknown as Parameters<typeof db.tasks.add>[0])
          await enqueueOutboxItem(db, 'tasks', 'insert', task.id, task, null)
        }
      })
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
      const now = new Date().toISOString()
      await db.transaction('rw', [db.inbox_items, db.outbox], async () => {
        await db.inbox_items.delete(id)
        await enqueueOutboxItem(db, 'inbox_items', 'delete', id, {
          id,
          deleted_at: now,
          updated_at: now,
        })
      })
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
