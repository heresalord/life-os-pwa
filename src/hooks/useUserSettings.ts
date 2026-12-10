import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import type { UserSettingsRow, UserSettingsUpdate } from '../api/userSettings'
import { useAuth } from './useAuth'
import { QK } from '../lib/queryKeys'
import { table, throwIfError, upsertRow } from '../lib/online'

export function useUserSettings(): {
  data: UserSettingsRow | null | undefined
  isLoading: boolean
  error: Error | null
  upsert: ReturnType<typeof useMutation<UserSettingsRow | undefined, Error, UserSettingsUpdate>>
} {
  const { user } = useAuth()
  const qc = useQueryClient()

  const query = useQuery<UserSettingsRow | null>({
    queryKey: QK.userSettings(user?.id ?? ''),
    enabled: !!user,
    staleTime: 30_000,
    queryFn: async () => {
      const { data, error } = await table('user_settings')
        .select('*')
        .eq('user_id', user!.id)
        .maybeSingle()
      throwIfError(error)
      return (data ?? null) as UserSettingsRow | null
    },
  })

  const upsert = useMutation<UserSettingsRow | undefined, Error, UserSettingsUpdate>({
    mutationFn: async (updates) => {
      if (!user) throw new Error('User not authenticated')
      // Natural-key upsert on user_id; the server row keeps its id.
      const row = await upsertRow<Record<string, unknown>>(
        'user_settings',
        {
          ...updates,
          user_id: user.id,
          deleted_at: null,
          updated_at: new Date().toISOString(),
        },
        'user_id',
      )
      return row as unknown as UserSettingsRow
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
