import type { LifeOSDatabase } from '../db'
import { SYNCED_TABLES, enqueueOutboxItem, drainOutbox } from './sync'
import Papa from 'papaparse'

/** Trigger a browser download for a Blob. */
function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
}

/**
 * Generic per-table CSV export — used by every module's "Export" button
 * (Tasks, Notes, Books, Goals, Agenda, Inbox, Finance). Flattens nested fields
 * (arrays/objects) to JSON strings so they survive round-tripping through
 * a spreadsheet without breaking columns.
 */
export async function exportTableCSV(
  db: LifeOSDatabase,
  table: keyof LifeOSDatabase & string,
  label: string
) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const allRows = await (db as any)[table].toArray()
  const data = allRows.filter((row: Record<string, unknown>) => !row.deleted_at)
  if (!data.length) { alert(`No ${label.toLowerCase()} to export`); return }

  const flattened = data.map((row: Record<string, unknown>) => {
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(row)) {
      out[k] = (v !== null && typeof v === 'object') ? JSON.stringify(v) : v
    }
    return out
  })

  const csv = Papa.unparse(flattened)
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
  downloadBlob(blob, `${label.toLowerCase().replace(/\s+/g, '_')}_${new Date().toISOString().split('T')[0]}.csv`)
}

export const ALL_DEXIE_TABLES = [
  'tasks',
  'transactions',
  'notes',
  'inbox_items',
  'books',
  'goals',
  'goal_events',
  'quotes',
  'agenda_blocks',
  'daily_records',
  'wallets',
  'budgets',
  'savings_goals',
  'debts',
  'projects',
  'habit_logs',
  'milestones',
  'reading_goals',
  'recurring_tasks',
  'user_settings',
  'user_profiles',
  'conversations',
  'conversation_members',
  'messages',
] as const

const SYNCED_TABLE_SET = new Set<string>(SYNCED_TABLES)

export interface FullBackupPayload {
  schema_version: number
  exported_at: string
  offline_queue: unknown[]
  data: Record<string, unknown[]>
}

/**
 * Export user data tables from Dexie to a single JSON backup.
 * Sync internals (`outbox`, `sync_state`) and ephemeral `notifications` are excluded.
 */
export async function exportAllDataToJson(db: LifeOSDatabase) {
  const data: Record<string, unknown[]> = {}
  for (const t of ALL_DEXIE_TABLES) {
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      data[t] = await (db as any)[t]?.toArray() ?? []
    } catch {
      data[t] = []
    }
  }

  const payload: FullBackupPayload = {
    schema_version: 2,
    exported_at: new Date().toISOString(),
    offline_queue: [],
    data,
  }

  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' })
  downloadBlob(blob, `life_os_full_backup_${new Date().toISOString().split('T')[0]}.json`)
}

/**
 * Import user data from a backup JSON file into Dexie, enqueue an upsert per
 * synced row into the outbox so changes reach Supabase, and clear sync cursors
 * so delta pull reconciles cleanly.
 */
export async function importAllDataFromJson(
  db: LifeOSDatabase,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  rawPayload: any,
  userId: string
): Promise<{ totalImported: number; tableCounts: Record<string, number> }> {
  const isV2 = rawPayload.schema_version === 2 && rawPayload.data
  const isV1 = rawPayload.schema_version === 1 && rawPayload.data
  const source: Record<string, unknown[]> = (isV2 || isV1) ? rawPayload.data : rawPayload

  let totalImported = 0
  const tableCounts: Record<string, number> = {}
  const now = new Date().toISOString()

  for (const table of ALL_DEXIE_TABLES) {
    const rows = source[table]
    if (!Array.isArray(rows) || rows.length === 0) continue

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const dexieTable = (db as any)[table]
    if (!dexieTable) continue

    const isSynced = SYNCED_TABLE_SET.has(table)
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const mapped = rows.map((r: any) => {
      const row = {
        ...r,
        user_id: userId,
        ...(isSynced ? { updated_at: r.updated_at || now } : {}),
      }
      if (!row.id && table !== 'user_settings' && table !== 'conversation_members') {
        row.id = crypto.randomUUID()
      }
      return row
    })

    if (isSynced) {
      await db.transaction('rw', [dexieTable, db.outbox], async () => {
        await dexieTable.bulkPut(mapped)
        for (const row of mapped) {
          const rowId = table === 'user_settings' ? userId : String(row.id)
          await enqueueOutboxItem(
            db,
            table,
            'insert',
            rowId,
            row as Record<string, unknown>,
            null
          )
        }
      })
    } else {
      await dexieTable.bulkPut(mapped)
    }

    totalImported += mapped.length
    tableCounts[table] = mapped.length
  }

  // Reset pull cursors so the next delta pull re-checks server state
  await db.sync_state.clear()

  if (navigator.onLine) {
    void drainOutbox(db)
  }

  return { totalImported, tableCounts }
}

export async function exportTransactionsCSV(db: LifeOSDatabase) {
  return exportTableCSV(db, 'transactions', 'Transactions')
}
