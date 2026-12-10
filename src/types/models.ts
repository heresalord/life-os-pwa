import type { Database } from './database'

/**
 * Row types for the online-first data layer. Supabase is the source of
 * truth; these mirror the generated Database types, extended with the
 * updated_at/deleted_at columns added by later migrations (the generated
 * types predate them).
 */
export type RowMeta = { updated_at?: string; deleted_at?: string | null }
type Row<T extends keyof Database['public']['Tables']> =
  Database['public']['Tables'][T]['Row'] & RowMeta

export type Task = Row<'tasks'>
export type Transaction = Row<'transactions'>
export type Goal = Row<'goals'>
export type GoalEvent = Row<'goal_events'>
export type HabitLog = Row<'habit_logs'>
export type Milestone = Row<'milestones'>
export type Book = Row<'books'>
export type Quote = Row<'quotes'>
export type ReadingGoal = Row<'reading_goals'>
export type AgendaBlock = Row<'agenda_blocks'>
export type InboxItem = Row<'inbox_items'>
export type Note = Row<'notes'>
export type DailyRecord = Row<'daily_records'>
export type UserProfile = Database['public']['Tables']['user_profiles']['Row']
export type UserSettings = Row<'user_settings'>
export type Wallet = Row<'wallets'>
export type Budget = Row<'budgets'>
export type SavingsGoal = Row<'savings_goals'>
export type Debt = Row<'debts'>
export type Project = Row<'projects'>

export interface RecurringTask {
  id: string
  user_id: string
  title: string
  priority: number | null
  repeat: 'daily' | 'weekdays' | 'weekends' | 'weekly' | 'monthly' | 'monthly_ordinal'
  days?: number[]
  day_of_week?: number
  day_of_month?: number
  ordinal?: number
  weekday?: number
  active: boolean
  created_at: string
  updated_at?: string
  deleted_at?: string | null
}

export interface Notification {
  id: string
  user_id: string
  title: string
  body: string
  type: string
  read: boolean
  read_at?: string | null
  action_url: string | null
  payload?: Record<string, unknown> | null
  created_at: string
}

export interface NotificationPreference {
  user_id: string
  event_type: string
  in_app: boolean
  email: boolean
  push: boolean
  created_at?: string
  updated_at?: string
}

export type Device = Database['public']['Tables']['devices']['Row']
export type NoteVersion = Database['public']['Tables']['note_versions']['Row']
export type FriendRequest = Database['public']['Tables']['friend_requests']['Row']
export type Friendship = Database['public']['Tables']['friendships']['Row']
export type Block = Database['public']['Tables']['blocks']['Row']
export type Conversation = Database['public']['Tables']['conversations']['Row']
export type ConversationMember = Database['public']['Tables']['conversation_members']['Row']
export type Message = Database['public']['Tables']['messages']['Row']

export interface MessageAttachment {
  type: 'note' | 'task' | 'inbox_item' | 'book' | 'quote'
  schema_version: number
  snapshot: Record<string, unknown>
}
