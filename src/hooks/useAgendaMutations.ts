import { useMutation, useQueryClient } from '@tanstack/react-query'
import { insertRow, selectRow, softDeleteRow, updateRow, upsertRow } from '../lib/online'
import type { AgendaBlock } from '../types/models'
import { useAuth } from './useAuth'
import { QK } from '../lib/queryKeys'
import {
  validateAgendaBlockInput,
  deterministicAgendaOccurrenceId,
  type AgendaRecurrenceLike,
} from '../lib/domainHelpers'

type AnyItem = { id: string; [key: string]: unknown }

export function getActualBlockId(id: string): string {
  if (id.startsWith('virtual__')) {
    const parts = id.split('__')
    return parts[1] || id
  }
  // Check for legacy virtual ID formatted as uuid-YYYY-MM-DD
  const legacyMatch = id.match(/^([0-9a-fA-F-]{36})-\d{4}-\d{2}-\d{2}$/)
  if (legacyMatch) {
    return legacyMatch[1]
  }
  return id
}

export function getVirtualOccurrenceDate(id: string): string | null {
  if (!id.startsWith('virtual__')) return null
  const parts = id.split('__')
  return parts[2] || null
}

function assertValidBlock(input: Parameters<typeof validateAgendaBlockInput>[0]): void {
  const error = validateAgendaBlockInput(input)
  if (error) throw new Error(error)
}

export function useAgendaMutations(date: string) {
  const { user } = useAuth()
  const qc = useQueryClient()
  const queryKey = QK.agenda(date, user?.id ?? '')
  const invalidate = () => qc.invalidateQueries({ queryKey: QK.agendaAll() })

  const addBlock = useMutation({
    mutationFn: async (payload: {
      description: string
      start_time: string
      end_time: string
      date: string
      all_day?: boolean
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      recurrence?: any
    }) => {
      if (!user) return
      assertValidBlock({
        date: payload.date,
        start_time: payload.start_time,
        end_time: payload.end_time,
        all_day: payload.all_day,
        recurrence: payload.recurrence as AgendaRecurrenceLike | null,
      })
      const now = new Date().toISOString()
      const block = {
        id: crypto.randomUUID(),
        user_id: user.id,
        date: payload.date,
        description: payload.description,
        start_time: payload.start_time,
        end_time: payload.end_time,
        all_day: payload.all_day ?? false,
        recurrence: payload.recurrence ?? null,
        created_at: now,
        updated_at: now,
      }
      return insertRow<AgendaBlock>('agenda_blocks', { ...block, deleted_at: null })
    },
    onMutate: async (payload) => {
      await qc.cancelQueries({ queryKey })
      const previous = qc.getQueryData<AnyItem[]>(queryKey)
      const optimistic: AnyItem = {
        id: `opt-${crypto.randomUUID()}`,
        user_id: user?.id,
        date: payload.date,
        description: payload.description,
        start_time: payload.start_time,
        end_time: payload.end_time,
        all_day: payload.all_day ?? false,
        recurrence: payload.recurrence ?? null,
        created_at: new Date().toISOString(),
      }
      qc.setQueryData<AnyItem[]>(queryKey, old => [...(old ?? []), optimistic])
      return { previous }
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.previous !== undefined) qc.setQueryData(queryKey, ctx.previous)
    },
    onSettled: () => invalidate(),
  })

  const updateBlock = useMutation({
    mutationFn: async ({ id, updates }: { id: string; updates: Record<string, unknown> }) => {
      const originalId = getActualBlockId(id)
      const occurrenceDate = getVirtualOccurrenceDate(id)
      const existing = await selectRow<AgendaBlock>('agenda_blocks', originalId)
      if (!existing) throw new Error('Agenda block not found')

      assertValidBlock({
        date: (updates.date as string) ?? occurrenceDate ?? existing.date,
        start_time: (updates.start_time as string) ?? existing.start_time,
        end_time: (updates.end_time as string) ?? existing.end_time,
        all_day: (updates.all_day as boolean) ?? existing.all_day ?? false,
        recurrence: (updates.recurrence as AgendaRecurrenceLike | null | undefined) ??
          (existing.recurrence as AgendaRecurrenceLike | null),
      })

      if (occurrenceDate && existing.recurrence) {
        // Editing one occurrence splits it off: the series gains an
        // exception for this date and a standalone block carries the edit.
        // No schema change — exceptions live in the recurrence JSON.
        const standaloneId = await deterministicAgendaOccurrenceId(originalId, occurrenceDate)
        const recurrence = existing.recurrence as AgendaRecurrenceLike
        const nextRecurrence = {
          ...recurrence,
          exceptions: [...new Set([...(recurrence.exceptions ?? []), occurrenceDate])],
        }
        const now = new Date().toISOString()
        const standalone = {
          ...existing,
          ...updates,
          id: standaloneId,
          date: (updates.date as string) ?? occurrenceDate,
          recurrence: null,
          deleted_at: null,
          created_at: now,
          updated_at: now,
        }
        await updateRow('agenda_blocks', originalId, { recurrence: nextRecurrence })
        await upsertRow('agenda_blocks', standalone as unknown as Record<string, unknown>, 'id')
        return
      }

      await updateRow('agenda_blocks', originalId, updates)
    },
    onMutate: async ({ id, updates }) => {
      await qc.cancelQueries({ queryKey })
      const previous = qc.getQueryData<AnyItem[]>(queryKey)
      qc.setQueryData<AnyItem[]>(queryKey, old =>
        (old ?? []).map(b => (b.id === id ? { ...b, ...updates } : b))
      )
      return { previous }
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.previous !== undefined) qc.setQueryData(queryKey, ctx.previous)
    },
    onSettled: () => invalidate(),
  })

  const deleteBlock = useMutation({
    mutationFn: async (id: string) => {
      const originalId = getActualBlockId(id)
      const occurrenceDate = getVirtualOccurrenceDate(id)
      const existing = await selectRow<AgendaBlock>('agenda_blocks', originalId)
      if (!existing) return

      if (occurrenceDate && existing.recurrence) {
        // Deleting one occurrence adds an exception; the series survives.
        const recurrence = existing.recurrence as AgendaRecurrenceLike
        const nextRecurrence = {
          ...recurrence,
          exceptions: [...new Set([...(recurrence.exceptions ?? []), occurrenceDate])],
        }
        await updateRow('agenda_blocks', originalId, { recurrence: nextRecurrence })
        return
      }

      await softDeleteRow('agenda_blocks', originalId)
    },
    onMutate: async (id) => {
      await qc.cancelQueries({ queryKey })
      const previous = qc.getQueryData<AnyItem[]>(queryKey)
      qc.setQueryData<AnyItem[]>(queryKey, old => (old ?? []).filter(b => b.id !== id))
      return { previous }
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.previous !== undefined) qc.setQueryData(queryKey, ctx.previous)
    },
    onSettled: () => invalidate(),
  })

  return { addBlock, updateBlock, deleteBlock }
}
