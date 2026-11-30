import type { Database } from '../types/database'

export interface SyncQueueItem {
  id: string; // uuid
  table: string;
  operation: 'insert' | 'update' | 'delete';
  payload: any;
  created_at: number;
  retries: number;
  synced: boolean;
}

/**
 * Sync v2 columns added by the 20261109_phase1_sync_v2 migration. The generated
 * Supabase types in ../types/database.ts predate it, so every synced table's
 * local row type is extended with them here (both optional: rows created before
 * the migration or built locally may not carry them yet).
 */
export type SyncMeta = { updated_at?: string; deleted_at?: string | null }
type Row<T extends keyof Database['public']['Tables']> =
  Database['public']['Tables'][T]['Row'] & SyncMeta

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

export interface Notification {
  id: string
  user_id: string
  title: string
  body: string
  type: string
  read: boolean
  read_at?: string | null
  action_url: string | null
  payload?: Record<string, any> | null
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

export interface OutboxRow {
  seq?: number
  id: string
  row_key: string // e.g. "notes:c3e6..."
  table: string
  op: 'insert' | 'update' | 'delete'
  row_id: string
  patch: Record<string, unknown>
  base_updated_at?: string | null
  attempts: number
  last_error?: string | null
  status: 'pending' | 'inflight' | 'failed' | 'blocked'
  created_at: string
  next_retry_at?: number
}

export interface SyncStateRow {
  table: string
  cursor: string
  last_pull_at?: string
}


