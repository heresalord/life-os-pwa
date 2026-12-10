import { supabase } from './supabase'
import { callRpc } from './rpc'
import type { NotificationPreference, Device } from '../types/models'

export interface EventCatalogItem {
  type: string
  /** English fallback; render via t(labelKey) for the active locale. */
  label: string
  labelKey: string
  /** English fallback; render via t(descriptionKey) for the active locale. */
  description: string
  descriptionKey: string
  category: 'social' | 'collaboration' | 'productivity' | 'finance'
  defaultInApp: boolean
  defaultEmail: boolean
  defaultPush: boolean
}

export const EVENT_CATALOG: Record<string, EventCatalogItem> = {
  'project.member_joined': {
    type: 'project.member_joined',
    label: 'Project Member Joined',
    labelKey: 'shell.notifications.events.project_member_joined.label',
    description: 'When someone joins or accepts your project invite',
    descriptionKey: 'shell.notifications.events.project_member_joined.description',
    category: 'collaboration',
    defaultInApp: true,
    defaultEmail: false,
    defaultPush: true
  },
  'share.invited': {
    type: 'share.invited',
    label: 'Invitation Received',
    labelKey: 'shell.notifications.events.share_invited.label',
    description: 'When you are invited to collaborate on a project, task, or note',
    descriptionKey: 'shell.notifications.events.share_invited.description',
    category: 'collaboration',
    defaultInApp: true,
    defaultEmail: true,
    defaultPush: true
  },
  'friend.request_received': {
    type: 'friend.request_received',
    label: 'Friend Request',
    labelKey: 'shell.notifications.events.friend_request_received.label',
    description: 'When someone sends you a friend connection request',
    descriptionKey: 'shell.notifications.events.friend_request_received.description',
    category: 'social',
    defaultInApp: true,
    defaultEmail: true,
    defaultPush: true
  },
  'friend.request_accepted': {
    type: 'friend.request_accepted',
    label: 'Friend Request Accepted',
    labelKey: 'shell.notifications.events.friend_request_accepted.label',
    description: 'When your friend connection request is accepted',
    descriptionKey: 'shell.notifications.events.friend_request_accepted.description',
    category: 'social',
    defaultInApp: true,
    defaultEmail: false,
    defaultPush: false
  },
  'note.shared': {
    type: 'note.shared',
    label: 'Note Shared',
    labelKey: 'shell.notifications.events.note_shared.label',
    description: 'When someone shares a note with you',
    descriptionKey: 'shell.notifications.events.note_shared.description',
    category: 'collaboration',
    defaultInApp: true,
    defaultEmail: false,
    defaultPush: false
  },
  'book.recommended': {
    type: 'book.recommended',
    label: 'Book Recommended',
    labelKey: 'shell.notifications.events.book_recommended.label',
    description: 'When a friend recommends a book to read',
    descriptionKey: 'shell.notifications.events.book_recommended.description',
    category: 'social',
    defaultInApp: true,
    defaultEmail: false,
    defaultPush: false
  },
  'finance.budget_warning': {
    type: 'finance.budget_warning',
    label: 'Budget Warning',
    labelKey: 'shell.notifications.events.budget_warning.label',
    description: 'When your spending reaches 80% or more of your budget limit',
    descriptionKey: 'shell.notifications.events.budget_warning.description',
    category: 'finance',
    defaultInApp: true,
    defaultEmail: true,
    defaultPush: true
  },
  'task.reminder': {
    type: 'task.reminder',
    label: 'Task Reminder',
    labelKey: 'shell.notifications.events.task_reminder.label',
    description: 'Reminders for scheduled, due, or overdue tasks',
    descriptionKey: 'shell.notifications.events.task_reminder.description',
    category: 'productivity',
    defaultInApp: true,
    defaultEmail: false,
    defaultPush: true
  }
}

/**
 * Returns merged preferences for a user: database overrides merged with catalog defaults.
 */
export async function getMergedNotificationPreferences(
  userId: string
): Promise<Record<string, NotificationPreference>> {
  const merged: Record<string, NotificationPreference> = {}

  // 1. Initialize with defaults from catalog
  for (const [eventType, item] of Object.entries(EVENT_CATALOG)) {
    merged[eventType] = {
      user_id: userId,
      event_type: eventType,
      in_app: item.defaultInApp,
      email: item.defaultEmail,
      push: item.defaultPush
    }
  }

  // 2. Query user preferences table from Supabase
  try {
    const { data, error } = await supabase
      .from('notification_preferences')
      .select('*')
      .eq('user_id', userId)

    if (error) {
      console.warn('[notifications] Failed to load preferences:', error)
      return merged
    }

    if (data) {
      for (const row of data) {
        if (merged[row.event_type]) {
          merged[row.event_type] = {
            ...merged[row.event_type],
            in_app: row.in_app,
            email: row.email,
            push: row.push,
            updated_at: row.updated_at
          }
        } else {
          merged[row.event_type] = row as NotificationPreference
        }
      }
    }
  } catch (err) {
    console.warn('[notifications] Error fetching preferences:', err)
  }

  return merged
}

/**
 * Updates a specific channel preference for an event type.
 */
export async function updateNotificationPreference(
  userId: string,
  eventType: string,
  channel: 'in_app' | 'email' | 'push',
  enabled: boolean
): Promise<{ ok: boolean; error?: string }> {
  try {
    const catalogItem = EVENT_CATALOG[eventType]
    const defaultInApp = catalogItem?.defaultInApp ?? true
    const defaultEmail = catalogItem?.defaultEmail ?? false
    const defaultPush = catalogItem?.defaultPush ?? false

    // Fetch existing or insert
    const { data: existing } = await supabase
      .from('notification_preferences')
      .select('*')
      .eq('user_id', userId)
      .eq('event_type', eventType)
      .maybeSingle()

    const updatedRow = {
      user_id: userId,
      event_type: eventType,
      in_app: channel === 'in_app' ? enabled : (existing?.in_app ?? defaultInApp),
      email: channel === 'email' ? enabled : (existing?.email ?? defaultEmail),
      push: channel === 'push' ? enabled : (existing?.push ?? defaultPush),
      updated_at: new Date().toISOString()
    }

    const { error } = await supabase
      .from('notification_preferences')
      .upsert(updatedRow, { onConflict: 'user_id,event_type' })

    if (error) throw error
    return { ok: true }
  } catch (err: any) {
    console.error('[notifications] Failed to update preference:', err)
    return { ok: false, error: err.message }
  }
}

/**
 * Registers or updates a device push token via the hardened RPC
 * (one account per token; direct table writes are revoked).
 */
export async function registerDeviceToken(
  _userId: string,
  token: string,
  platform: 'ios' | 'android' | 'web' | 'pwa'
): Promise<Device | null> {
  const { data, error } = await callRpc<Device>('register_push_token', {
    p_platform: platform,
    p_token: token,
  })
  if (error) {
    console.warn('[devices] Error registering device token:', error.message)
    return null
  }
  return data
}

/**
 * Removes a device token on sign out or push opt-out via RPC.
 */
export async function unregisterDeviceToken(
  _userId: string,
  token: string
): Promise<void> {
  const { error } = await callRpc<boolean>('unregister_push_token', { p_token: token })
  if (error) console.warn('[devices] Failed to unregister device token:', error.message)
}

/**
 * Dispatches a domain event via database notify function.
 */
export async function sendNotification(
  userId: string,
  type: string,
  payload: {
    title: string
    body: string
    action_url?: string
    [key: string]: any
  }
): Promise<{ ok: boolean; notificationId?: string; error?: string }> {
  try {
    const { data: { user } } = await supabase.auth.getUser()
    // Defense-in-depth: client can only notify self directly
    if (user && user.id !== userId) {
      throw new Error('Direct cross-user notifications are forbidden. Use database triggers.')
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data, error } = await (supabase.rpc as any)('notify', {
      p_user_id: userId,
      p_type: type,
      p_payload: payload
    })

    if (error) throw error
    return { ok: true, notificationId: data }
  } catch (err: any) {
    console.error('[notifications] sendNotification failed:', err)
    return { ok: false, error: err.message }
  }
}
