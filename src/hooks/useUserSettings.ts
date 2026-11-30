import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import type { UserSettingsRow, UserSettingsUpdate } from '../api/userSettings'
import { useAuth } from './useAuth'
import { useDb } from '../db/DbContext'
import { enqueueOutboxItem } from '../lib/sync'
import { QK } from '../lib/queryKeys'

export function useUserSettings(): {
  data: UserSettingsRow | null | undefined
  isLoading: boolean
  error: Error | null
  upsert: ReturnType<typeof useMutation<UserSettingsRow | undefined, Error, UserSettingsUpdate>>
} {
  const { user } = useAuth()
  const db = useDb()
  const qc = useQueryClient()

  const query = useQuery<UserSettingsRow | null>({
    queryKey: QK.userSettings(user?.id ?? ''),
    enabled: !!user,
    // Settings are fed from Dexie + delta pull + realtime
    staleTime: Infinity,
    queryFn: async () => {
      const local = (await db.user_settings.get(user!.id)) ?? null
      return local as UserSettingsRow | null
    },
  })

  const upsert = useMutation<UserSettingsRow | undefined, Error, UserSettingsUpdate>({
    mutationFn: async (updates) => {
      if (!user) return undefined
      const now = new Date().toISOString()
      const existing = await db.user_settings.get(user.id)

      const localRecord = {
        ...(existing ?? {
          id: crypto.randomUUID(),
          user_id: user.id,
        }),
        ...updates,
        user_id: user.id,
        updated_at: now,
      } as UserSettingsRow

      // When existing is absent locally, omit random id in server patch so
      // Postgres ON CONFLICT (user_id) preserves the server row's id if one exists.
      const serverPatch: Record<string, unknown> = existing?.id
        ? { ...localRecord }
        : { ...updates, user_id: user.id, updated_at: now }

      await db.transaction('rw', [db.user_settings, db.outbox], async () => {
        await db.user_settings.put(localRecord as Parameters<typeof db.user_settings.put>[0])
        await enqueueOutboxItem(
          db,
          'user_settings',
          existing ? 'update' : 'insert',
          user.id,
          serverPatch,
          existing?.updated_at || null
        )
      })

      return localRecord
    },
    onSuccess: (data) => {
      if (data && user) {
        qc.setQueryData(QK.userSettings(user.id), data)
      }
    },
  })

  return {
    data: query.data,
    isLoading: query.isLoading,
    error: query.error,
    upsert,
  }
}
