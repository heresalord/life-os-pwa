import React, { createContext, useEffect } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import type { UseMutationResult } from '@tanstack/react-query'
import { supabase } from '../lib/supabase'
import { useAuth } from './AuthContext'
import type { Notification } from '../types/models'
import { table, throwIfError } from '../lib/online'

interface NotificationContextValue {
  notifications: Notification[]
  isLoading: boolean
  unreadCount: number
  markAsRead: UseMutationResult<void, Error, string, unknown>
  markAllAsRead: UseMutationResult<void, Error, void, unknown>
  deleteNotification: UseMutationResult<void, Error, string, unknown>
  deleteAllNotifications: UseMutationResult<void, Error, void, unknown>
}

export const NotificationContext = createContext<NotificationContextValue | null>(null)

/**
 * Online-first notifications: Supabase rows are the source of truth,
 * Realtime invalidates the query, and read/delete actions write directly
 * (failures surface via the global mutation error toast).
 */
export function NotificationProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth()
  const queryClient = useQueryClient()
  const queryKey = ['notifications', user?.id] as const

  const query = useQuery({
    queryKey,
    enabled: !!user,
    staleTime: 30_000,
    queryFn: async () => {
      const { data, error } = await table('notifications')
        .select('*')
        .eq('user_id', user!.id)
        .order('created_at', { ascending: false })
        .limit(200)
      throwIfError(error)
      return (data ?? []) as Notification[]
    },
  })

  useEffect(() => {
    if (!user) return
    const channel = supabase
      .channel(`notifications-realtime:${user.id}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'notifications',
          filter: `user_id=eq.${user.id}`,
        },
        () => {
          queryClient.invalidateQueries({ queryKey: ['notifications', user.id] })
        }
      )
      .subscribe()

    return () => {
      void supabase.removeChannel(channel)
    }
  }, [user, queryClient])

  const invalidate = () =>
    queryClient.invalidateQueries({ queryKey: ['notifications', user?.id] })

  const markAsRead = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await table('notifications')
        .update({ read: true, read_at: new Date().toISOString() })
        .eq('id', id)
      throwIfError(error)
    },
    onMutate: async (id) => {
      await queryClient.cancelQueries({ queryKey })
      const previous = queryClient.getQueryData<Notification[]>(queryKey)
      queryClient.setQueryData<Notification[]>(queryKey, old =>
        (old ?? []).map(n => (n.id === id ? { ...n, read: true } : n)),
      )
      return { previous }
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.previous) queryClient.setQueryData(queryKey, ctx.previous)
    },
    onSettled: invalidate,
  })

  const markAllAsRead = useMutation({
    mutationFn: async () => {
      if (!user) return
      const { error } = await table('notifications')
        .update({ read: true, read_at: new Date().toISOString() })
        .eq('user_id', user.id)
        .eq('read', false)
      throwIfError(error)
    },
    onMutate: async () => {
      await queryClient.cancelQueries({ queryKey })
      const previous = queryClient.getQueryData<Notification[]>(queryKey)
      queryClient.setQueryData<Notification[]>(queryKey, old =>
        (old ?? []).map(n => ({ ...n, read: true })),
      )
      return { previous }
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.previous) queryClient.setQueryData(queryKey, ctx.previous)
    },
    onSettled: invalidate,
  })

  const deleteNotification = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await table('notifications').delete().eq('id', id)
      throwIfError(error)
    },
    onMutate: async (id) => {
      await queryClient.cancelQueries({ queryKey })
      const previous = queryClient.getQueryData<Notification[]>(queryKey)
      queryClient.setQueryData<Notification[]>(queryKey, old =>
        (old ?? []).filter(n => n.id !== id),
      )
      return { previous }
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.previous) queryClient.setQueryData(queryKey, ctx.previous)
    },
    onSettled: invalidate,
  })

  const deleteAllNotifications = useMutation({
    mutationFn: async () => {
      if (!user) return
      const { error } = await table('notifications')
        .delete()
        .eq('user_id', user.id)
      throwIfError(error)
    },
    onMutate: async () => {
      await queryClient.cancelQueries({ queryKey })
      const previous = queryClient.getQueryData<Notification[]>(queryKey)
      queryClient.setQueryData<Notification[]>(queryKey, [])
      return { previous }
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.previous) queryClient.setQueryData(queryKey, ctx.previous)
    },
    onSettled: invalidate,
  })

  const value: NotificationContextValue = {
    notifications: query.data || [],
    isLoading: query.isLoading,
    unreadCount: (query.data || []).filter(n => !n.read).length,
    markAsRead,
    markAllAsRead,
    deleteNotification,
    deleteAllNotifications,
  }

  return (
    <NotificationContext.Provider value={value}>
      {children}
    </NotificationContext.Provider>
  )
}
