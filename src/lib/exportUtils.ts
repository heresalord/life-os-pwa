// The online data layer is imported lazily inside the functions that
// need it so the pure validation helpers stay unit-testable without a
// Supabase client.

/**
 * Import/export with validation.
 *
 * - CSV cells are neutralized against spreadsheet formula injection.
 * - JSON import is schema/size validated, prototype-pollution keys and
 *   sensitive fields (pin_hash) are stripped, ownership is forced to the
 *   importing user, and only known tables (+ a sanitized profile) may be
 *   imported. Conversations/messages are export-only: importing them could
 *   forge other people's messages, so they are skipped and reported.
 * - Heavy dependencies (papaparse) are loaded lazily so the
 *   pure validation helpers stay unit-testable.
 */

export const MAX_IMPORT_TOTAL_ROWS = 50_000
export const MAX_IMPORT_ROWS_PER_TABLE = 10_000
export const MAX_EXPORT_ROWS = 50_000
const MAX_ROW_KEYS = 100
const MAX_STRING_LENGTH = 1_000_000
const MAX_DEPTH = 10

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Tables that may be imported into the user's account. */
export const IMPORTABLE_TABLES = [
  'notes',
  'inbox_items',
  'tasks',
  'recurring_tasks',
  'transactions',
  'wallets',
  'budgets',
  'savings_goals',
  'debts',
  'goals',
  'goal_events',
  'habit_logs',
  'milestones',
  'books',
  'quotes',
  'reading_goals',
  'agenda_blocks',
  'daily_records',
  'projects',
  'user_settings',
] as const

const SENSITIVE_KEYS = new Set(['pin_hash'])
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype'])

/**
 * Neutralize a CSV cell against formula injection: values whose first
 * non-space character could start a spreadsheet formula (= + - @ | %)
 * or a control character are prefixed with a single quote.
 */
export function neutralizeCsvCell(value: unknown): unknown {
  if (typeof value !== 'string') return value
  if (/^[\s]*[=+\-@|%]/.test(value) || /^[\t\r\n]/.test(value)) {
    return `'${value}`
  }
  return value
}

export function flattenRowForCsv(
  row: Record<string, unknown>
): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(row)) {
    if (SENSITIVE_KEYS.has(key)) continue
    const flat =
      value !== null && typeof value === 'object'
        ? JSON.stringify(value)
        : value
    out[key] = neutralizeCsvCell(flat)
  }
  return out
}

function sanitizeValue(value: unknown, depth: number): unknown {
  if (depth > MAX_DEPTH) throw new Error('Import data is nested too deeply')
  if (value === null || typeof value === 'boolean') return value
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new Error('Import contains invalid numbers')
    return value
  }
  if (typeof value === 'string') {
    if (value.length > MAX_STRING_LENGTH) {
      throw new Error('Import contains an oversized text field')
    }
    return value
  }
  if (Array.isArray(value)) {
    if (value.length > 10_000) throw new Error('Import contains an oversized list')
    return value.map((item) => sanitizeValue(item, depth + 1))
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      if (FORBIDDEN_KEYS.has(key) || SENSITIVE_KEYS.has(key)) continue
      out[key] = sanitizeValue(item, depth + 1)
    }
    return out
  }
  throw new Error('Import contains unsupported values')
}

export interface ValidatedImport {
  tables: Record<string, Record<string, unknown>[]>
  profile: Record<string, unknown> | null
  skippedTables: string[]
  totalRows: number
}

/**
 * Validate and sanitize a backup payload for import by `userId`.
 * Throws with a user-facing message on structural problems.
 */
export function validateImportPayload(
  rawPayload: unknown,
  userId: string
): ValidatedImport {
  if (!rawPayload || typeof rawPayload !== 'object' || Array.isArray(rawPayload)) {
    throw new Error('Invalid backup file')
  }
  const root = rawPayload as Record<string, unknown>
  const source =
    (root.schema_version === 2 || root.schema_version === 1) &&
    root.data &&
    typeof root.data === 'object' &&
    !Array.isArray(root.data)
      ? (root.data as Record<string, unknown>)
      : root

  const tables: Record<string, Record<string, unknown>[]> = {}
  const skippedTables: string[] = []
  let totalRows = 0
  let profile: Record<string, unknown> | null = null

  for (const [table, rows] of Object.entries(source)) {
    if (!Array.isArray(rows) || rows.length === 0) continue

    if (table === 'user_profiles') {
      const first = rows[0]
      if (first && typeof first === 'object' && !Array.isArray(first)) {
        const clean = sanitizeValue(first, 0) as Record<string, unknown>
        profile = {
          id: userId,
          display_name:
            typeof clean.display_name === 'string'
              ? clean.display_name.slice(0, 80)
              : null,
          avatar_url:
            typeof clean.avatar_url === 'string' &&
            (clean.avatar_url.startsWith('https://') ||
              clean.avatar_url.startsWith('data:image/'))
              ? clean.avatar_url.slice(0, 262_144)
              : null,
          timezone:
            typeof clean.timezone === 'string'
              ? clean.timezone.slice(0, 64)
              : 'UTC',
          onboarded: clean.onboarded === true,
        }
      }
      continue
    }

    if (!(IMPORTABLE_TABLES as readonly string[]).includes(table)) {
      skippedTables.push(table)
      continue
    }
    if (rows.length > MAX_IMPORT_ROWS_PER_TABLE) {
      throw new Error(`Backup has too many ${table} rows`)
    }
    totalRows += rows.length
    if (totalRows > MAX_IMPORT_TOTAL_ROWS) {
      throw new Error('Backup is too large to import')
    }

    tables[table] = rows.map((rawRow) => {
      if (!rawRow || typeof rawRow !== 'object' || Array.isArray(rawRow)) {
        throw new Error(`Backup contains an invalid ${table} row`)
      }
      if (Object.keys(rawRow).length > MAX_ROW_KEYS) {
        throw new Error(`Backup contains an oversized ${table} row`)
      }
      const row = sanitizeValue(rawRow, 0) as Record<string, unknown>
      // Ownership is always the importing user; identity must be a UUID.
      row.user_id = userId
      if (typeof row.id !== 'string' || !UUID_RE.test(row.id)) {
        row.id = crypto.randomUUID()
      }
      // Foreign keys must be UUIDs or null.
      for (const key of Object.keys(row)) {
        if (key.endsWith('_id') && key !== 'user_id' && key !== 'id') {
          const value = row[key]
          if (value !== null && value !== undefined &&
              (typeof value !== 'string' || !UUID_RE.test(value))) {
            row[key] = null
          }
        }
      }
      if (table === 'user_settings') {
        if (row.locale !== 'en' && row.locale !== 'fr') delete row.locale
      }
      return row
    })
  }

  return { tables, profile, skippedTables, totalRows }
}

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

async function fetchUserRows(
  tableName: string,
  userId: string,
): Promise<Record<string, unknown>[]> {
  const { table, throwIfError } = await import('./online')
  const PAGE = 1000
  const rows: Record<string, unknown>[] = []
  for (let page = 0; rows.length < MAX_EXPORT_ROWS; page++) {
    const { data, error } = await table(tableName)
      .select('*')
      .eq('user_id', userId)
      .range(page * PAGE, page * PAGE + PAGE - 1)
    throwIfError(error)
    const batch = (data ?? []) as Record<string, unknown>[]
    rows.push(...batch)
    if (batch.length < PAGE) break
  }
  return rows.slice(0, MAX_EXPORT_ROWS)
}

/**
 * Generic per-table CSV export from Supabase. Nested fields are flattened
 * to JSON strings; every cell is formula-neutralized; pin_hash excluded.
 */
export async function exportTableCSV(
  userId: string,
  tableName: string,
  label: string
) {
  const allRows = await fetchUserRows(tableName, userId)
  const data = allRows.filter((row) => !row.deleted_at)
  if (!data.length) {
    return false
  }
  const { default: Papa } = await import('papaparse')
  const csv = Papa.unparse(data.map(flattenRowForCsv))
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
  downloadBlob(
    blob,
    `${label.toLowerCase().replace(/\s+/g, '_')}_${new Date().toISOString().split('T')[0]}.csv`
  )
  return true
}

export const EXPORT_TABLES = [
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
] as const

export interface FullBackupPayload {
  schema_version: number
  exported_at: string
  data: Record<string, unknown[]>
}

function stripSensitive(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stripSensitive)
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEYS.has(key)) continue
      out[key] = stripSensitive(item)
    }
    return out
  }
  return value
}

/** Export the user's Supabase data to a single JSON backup. */
export async function exportAllDataToJson(userId: string) {
  const { table, throwIfError } = await import('./online')
  const data: Record<string, unknown[]> = {}
  for (const tableName of EXPORT_TABLES) {
    const rows = await fetchUserRows(tableName, userId)
    data[tableName] = rows.map(stripSensitive)
  }
  const { data: profile, error } = await table('user_profiles')
    .select('*')
    .eq('id', userId)
    .maybeSingle()
  throwIfError(error)
  data.user_profiles = profile ? [stripSensitive(profile)] : []

  const payload: FullBackupPayload = {
    schema_version: 2,
    exported_at: new Date().toISOString(),
    data,
  }

  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: 'application/json',
  })
  downloadBlob(
    blob,
    `life_os_full_backup_${new Date().toISOString().split('T')[0]}.json`
  )
}

/**
 * Import a validated backup directly into Supabase (upsert by id;
 * user_settings by user_id). Non-importable tables
 * (messages/conversations) are skipped and reported.
 */
export async function importAllDataFromJson(
  rawPayload: unknown,
  userId: string
): Promise<{
  totalImported: number
  tableCounts: Record<string, number>
  skippedTables: string[]
}> {
  const { table, throwIfError } = await import('./online')
  const validated = validateImportPayload(rawPayload, userId)
  const now = new Date().toISOString()
  const tableCounts: Record<string, number> = {}
  let totalImported = 0

  for (const [tableName, rows] of Object.entries(validated.tables)) {
    const mapped: Record<string, unknown>[] = rows.map((row) => ({
      ...row,
      updated_at:
        typeof row.updated_at === 'string' ? row.updated_at : now,
    }))
    const onConflict = tableName === 'user_settings' ? 'user_id' : 'id'
    const CHUNK = 500
    for (let i = 0; i < mapped.length; i += CHUNK) {
      const { error } = await table(tableName).upsert(
        mapped.slice(i, i + CHUNK),
        { onConflict },
      )
      throwIfError(error)
    }
    totalImported += mapped.length
    tableCounts[tableName] = mapped.length
  }

  if (validated.profile) {
    const { error } = await table('user_profiles').upsert(validated.profile, {
      onConflict: 'id',
    })
    throwIfError(error)
  }

  return {
    totalImported,
    tableCounts,
    skippedTables: validated.skippedTables,
  }
}

export async function exportTransactionsCSV(userId: string) {
  return exportTableCSV(userId, 'transactions', 'Transactions')
}
