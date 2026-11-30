import React, { createContext, useEffect } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import type { UseMutationResult } from '@tanstack/react-query'
import { supabase } from '../lib/supabase'
import { useDb } from '../db/DbContext'
import { useAuth } from './AuthContext'
import type { Notification } from '../db/schema'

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

export function NotificationProvider({ children }: { children: React.ReactNode }) {
  const db = useDb()
  const { user } = useAuth()
  const queryClient = useQueryClient()

  const query = useQuery({
    queryKey: ['notifications', user?.id],
    enabled: !!user,
    staleTime: 30_000,
    queryFn: async () => {
      const local = await db.notifications.orderBy('created_at').reverse().toArray()

      if (navigator.onLine && user) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        void (supabase as any)
          .from('notifications')
          .select('*')
          .eq('user_id', user.id)
          .order('created_at', { ascending: false })
          .limit(50)
          .then(async ({ data, error }: { data: Notification[] | null; error: unknown }) => {
            if (error || !data) return
            await db.notifications.bulkPut(data)
            const idsOnServer = new Set(data.map(d => d.id))
            const localNotifs = await db.notifications.toArray()
            const toDelete = localNotifs.filter(n => !idsOnServer.has(n.id)).map(n => n.id)
            if (toDelete.length > 0) {
              await db.notifications.bulkDelete(toDelete)
            }
            queryClient.setQueryData(['notifications', user.id], data)
          })
          .catch(() => { /* offline or transient error */ })
      }

      return local as Notification[]
    },
  })

  // Subscribe to real-time changes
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
        async (payload) => {
          if (payload.eventType === 'INSERT' || payload.eventType === 'UPDATE') {
            await db.notifications.put(payload.new as Notification)
          } else if (payload.eventType === 'DELETE') {
            const deletedId = (payload.old as { id?: string }).id
            if (deletedId) {
              await db.notifications.delete(deletedId)
            }
          }
          queryClient.invalidateQueries({ queryKey: ['notifications', user.id] })
        }
      )
      .subscribe()

    return () => {
      supabase.removeChannel(channel)
    }
  }, [user, queryClient, db])

  const markAsRead = useMutation({
    mutationFn: async (id: string) => {
      const nowIso = new Date().toISOString()
      const local = await db.notifications.get(id)
      if (local) {
        await db.notifications.put({ ...local, read: true, read_at: nowIso })
      }
      if (navigator.onLine) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const { error } = await (supabase as any)
          .from('notifications')
          .update({ read: true, read_at: nowIso })
          .eq('id', id)
        if (error) console.warn('[markAsRead] Supabase sync failed:', error)
      }
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ['notifications', user?.id] })
    },
  })

  const markAllAsRead = useMutation({
    mutationFn: async () => {
      if (!user) return
      const nowIso = new Date().toISOString()
      const allLocal = await db.notifications.toArray()
      const toUpdate = allLocal.filter(n => !n.read)
      for (const notif of toUpdate) {
        await db.notifications.put({ ...notif, read: true, read_at: nowIso })
      }
      if (navigator.onLine) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const { error } = await (supabase as any)
          .from('notifications')
          .update({ read: true, read_at: nowIso })
          .eq('user_id', user.id)
          .eq('read', false)
        if (error) console.warn('[markAllAsRead] Supabase sync failed:', error)
      }
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ['notifications', user?.id] })
    },
  })

  const deleteNotification = useMutation({
    mutationFn: async (id: string) => {
      await db.notifications.delete(id)
      if (navigator.onLine) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const { error } = await (supabase as any)
          .from('notifications')
          .delete()
          .eq('id', id)
        if (error) console.warn('[deleteNotification] Supabase sync failed:', error)
      }
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ['notifications', user?.id] })
    },
  })

  const deleteAllNotifications = useMutation({
    mutationFn: async () => {
      if (!user) return
      const allLocal = await db.notifications.toArray()
      const idsToDelete = allLocal.map(n => n.id)
      if (idsToDelete.length > 0) {
        await db.notifications.bulkDelete(idsToDelete)
      }
      if (navigator.onLine) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const { error } = await (supabase as any)
          .from('notifications')
          .delete()
          .eq('user_id', user.id)
        if (error) console.warn('[deleteAllNotifications] Supabase sync failed:', error)
      }
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ['notifications', user?.id] })
    },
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
