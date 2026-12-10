// Kairo MCP tool registry + handlers.
//
// Every handler runs through `runTool`, which enforces, in order:
//   1. grant + scope authorization (core.authorizeTool, grant re-read per
//      request by index.ts so revocation is immediate)
//   2. per-user/client/tool rate limit (Postgres RPC, fail closed)
//   3. idempotency for writes (replay stored response, conflict on reuse
//      with a different payload)
//   4. the handler itself, always as the authorizing user under RLS
//      (ctx.db is the user-scoped client; there is no service-role client
//      anywhere in this function)
//   5. audit log append with a redacted summary (field names/ids only)
//
// Handlers additionally assert row ownership (owned-only in v1, even where
// legacy sharing policies would allow more), parent ownership, optimistic
// concurrency via expected_updated_at, soft-delete only, and PIN-locked
// note exclusion. Column allowlists below are the only columns ever read
// or written; pin_hash is selected only to detect locked notes and is
// stripped before anything is returned or audited.

// deno-lint-ignore-file no-explicit-any
import { z } from 'npm:zod@^4.3.6'
import {
  assertExpectedUpdatedAt,
  assertNoteAccessible,
  assertNotDeleted,
  assertOwned,
  auditSummary,
  authorizeTool,
  clampPagination,
  decideIdempotency,
  hasScope,
  idempotencyHash,
  isPinLocked,
  mapError,
  McpToolError,
  optionalDate,
  rateLimitFor,
  requireDate,
  requireIdempotencyKey,
  requireTime,
  requireUuid,
  sanitizeSearchTerm,
  toolDescription,
  toolMeta,
  UNTRUSTED_CONTENT_NOTICE,
  type AgentGrant,
  type McpScope,
} from './core.ts'

export interface McpContext {
  /** User-scoped Supabase client (RLS applies). Never a service-role client. */
  db: any
  userId: string
  clientId: string
  grant: AgentGrant | null
}

type Row = Record<string, any>

// ---------------------------------------------------------------------------
// Column allowlists
// ---------------------------------------------------------------------------

const COLUMNS: Record<string, string> = {
  tasks:
    'id,user_id,date,title,completed,skipped,priority,completed_at,due_date,description,tags,subtasks,kanban_status,project_id,time_block_start,time_block_end,created_at,updated_at,deleted_at',
  inbox_items:
    'id,user_id,text,type,processed,processed_at,processed_to,archived_at,captured_at,updated_at,deleted_at',
  notes:
    'id,user_id,date,title,content,template,pinned,folder,word_count,is_template,created_at,updated_at,deleted_at',
  agenda_blocks:
    'id,user_id,date,start_time,end_time,description,all_day,recurrence,created_at,updated_at,deleted_at',
  goals:
    'id,user_id,name,goal_type,measurement_type,target,currency,start_date,end_date,state,is_completed,sub_goals,tracker_type,category,habit_schedule,habit_streak,last_checkin,project_id,created_at,updated_at,deleted_at',
  daily_records:
    'id,user_id,date,mood,intent,reflections,energy_am,energy_pm,gratitude,win_of_day,went_well,do_differently,tomorrow_focus,morning_complete,evening_complete,day_score,journal,created_at,updated_at,deleted_at',
  transactions:
    'id,user_id,date,type,amount,category,method,description,wallet_id,transfer_to_wallet_id,notes,created_at,updated_at,deleted_at',
  books:
    'id,user_id,title,author,cover_url,status,started_at,finished_at,current_page,total_pages,rating,tags,reflection,genre,isbn,language,source,added_at,created_at,updated_at,deleted_at',
  projects: 'id,user_id,name,color,description,archived,created_at,updated_at,deleted_at',
}

function stripInternal(row: Row | null): Row | null {
  if (!row) return row
  const { pin_hash: _pin, ...rest } = row
  return rest
}

function dbError(error: any): McpToolError {
  // Do not surface PostgREST/SQL detail to the agent.
  console.error('mcp db error', error?.code ?? 'unknown')
  return new McpToolError('internal', 'Database operation failed. The request was not applied.')
}

// ---------------------------------------------------------------------------
// Generic row helpers (all owner-scoped, soft-delete aware)
// ---------------------------------------------------------------------------

async function listRows(
  ctx: McpContext,
  table: string,
  opts: {
    orderBy?: string
    ascending?: boolean
    limit?: unknown
    offset?: unknown
    apply?: (q: any) => any
  } = {},
): Promise<{ items: Row[]; limit: number; offset: number; has_more: boolean }> {
  const { limit, offset } = clampPagination(opts)
  let q = ctx.db
    .from(table)
    .select(COLUMNS[table])
    .eq('user_id', ctx.userId)
    .is('deleted_at', null)
  if (table === 'notes') q = q.is('pin_hash', null)
  if (opts.apply) q = opts.apply(q)
  q = q
    .order(opts.orderBy ?? 'updated_at', { ascending: opts.ascending ?? false })
    .range(offset, offset + limit) // one extra row to compute has_more
  const { data, error } = await q
  if (error) throw dbError(error)
  const rows = (data ?? []) as Row[]
  return {
    items: rows.slice(0, limit).map((r) => stripInternal(r) as Row),
    limit,
    offset,
    has_more: rows.length > limit,
  }
}

async function getRow(
  ctx: McpContext,
  table: string,
  id: unknown,
  entity: string,
): Promise<Row> {
  const uuid = requireUuid(id, 'id')
  const columns = table === 'notes' ? `${COLUMNS[table]},pin_hash` : COLUMNS[table]
  const { data, error } = await ctx.db
    .from(table)
    .select(columns)
    .eq('id', uuid)
    .eq('user_id', ctx.userId)
    .maybeSingle()
  if (error) throw dbError(error)
  assertOwned(data, ctx.userId, entity)
  assertNotDeleted(data, entity)
  if (table === 'notes') assertNoteAccessible({ pin_locked: isPinLocked(data) })
  return stripInternal(data) as Row
}

async function assertParentOwned(
  ctx: McpContext,
  table: string,
  id: unknown,
  entity: string,
): Promise<void> {
  if (id === undefined || id === null) return
  await getRow(ctx, table, id, entity)
}

async function insertRow(ctx: McpContext, table: string, fields: Row): Promise<Row> {
  const { data, error } = await ctx.db
    .from(table)
    .insert({ ...fields, user_id: ctx.userId })
    .select(COLUMNS[table])
    .single()
  if (error) throw dbError(error)
  return stripInternal(data) as Row
}

async function updateRow(
  ctx: McpContext,
  table: string,
  id: unknown,
  entity: string,
  expectedUpdatedAt: unknown,
  patch: Row,
): Promise<Row> {
  const current = await getRow(ctx, table, id, entity)
  assertExpectedUpdatedAt(current, expectedUpdatedAt, entity)
  const clean = { ...patch }
  delete clean.id
  delete clean.user_id
  delete clean.deleted_at
  delete clean.pin_hash
  if (Object.keys(clean).length === 0) {
    throw new McpToolError('invalid_input', 'No updatable fields were provided.')
  }
  const { data, error } = await ctx.db
    .from(table)
    .update(clean)
    .eq('id', current.id)
    .eq('user_id', ctx.userId)
    .eq('updated_at', current.updated_at) // atomic compare-and-swap
    .is('deleted_at', null)
    .select(COLUMNS[table])
    .maybeSingle()
  if (error) throw dbError(error)
  if (!data) {
    throw new McpToolError(
      'conflict',
      `${entity} changed concurrently. Re-read it and retry with the new expected_updated_at.`,
    )
  }
  return stripInternal(data) as Row
}

function pick(input: Row, allowed: string[]): Row {
  const out: Row = {}
  for (const key of allowed) if (input[key] !== undefined) out[key] = input[key]
  return out
}

// ---------------------------------------------------------------------------
// runTool wrapper: authz, rate limit, idempotency, audit, envelope
// ---------------------------------------------------------------------------

async function audit(
  ctx: McpContext,
  tool: string,
  status: 'ok' | 'error' | 'denied' | 'replayed',
  input: Row,
  extra: { errorCode?: string; entityType?: string; entityId?: string } = {},
): Promise<void> {
  try {
    await ctx.db.from('agent_audit_log').insert({
      user_id: ctx.userId,
      client_id: ctx.clientId,
      tool,
      action: toolMeta(tool).action,
      status,
      error_code: extra.errorCode ?? null,
      entity_type: extra.entityType ?? null,
      entity_id: extra.entityId ?? null,
      summary: auditSummary(input),
    })
  } catch (err) {
    console.error('mcp audit insert failed', err instanceof Error ? err.message : 'unknown')
  }
}

function envelope(data: unknown, isError = false) {
  return {
    content: [
      {
        type: 'text' as const,
        text: JSON.stringify({ data, notice: UNTRUSTED_CONTENT_NOTICE }),
      },
    ],
    ...(isError ? { isError: true } : {}),
  }
}

async function runTool(
  ctx: McpContext,
  name: string,
  input: Row,
  handler: (scopes: McpScope[]) => Promise<unknown>,
) {
  const meta = toolMeta(name)
  try {
    const { scopes } = authorizeTool(ctx.grant, ctx.userId, ctx.clientId, name)

    const { limit, windowSeconds } = rateLimitFor(meta.action)
    const { data: count, error: rateError } = await ctx.db.rpc('agent_check_rate_limit', {
      p_client_id: ctx.clientId,
      p_tool: name,
      p_window_seconds: windowSeconds,
    })
    if (rateError || typeof count !== 'number') {
      throw new McpToolError('internal', 'Rate limiting is unavailable; failing closed.')
    }
    if (count > limit) {
      throw new McpToolError(
        'rate_limited',
        `Rate limit exceeded for ${name} (${limit} per ${windowSeconds}s). Retry later.`,
      )
    }

    let idempotencyKey: string | null = null
    let requestHash: string | null = null
    if (meta.action === 'write') {
      idempotencyKey = requireIdempotencyKey(input.idempotency_key)
      const { idempotency_key: _k, ...rest } = input
      requestHash = await idempotencyHash(name, rest)
      const { data: existing, error } = await ctx.db
        .from('agent_idempotency_keys')
        .select('request_hash,response')
        .eq('user_id', ctx.userId)
        .eq('client_id', ctx.clientId)
        .eq('idempotency_key', idempotencyKey)
        .maybeSingle()
      if (error) throw dbError(error)
      const decision = decideIdempotency(existing, requestHash)
      if (decision.action === 'conflict') {
        throw new McpToolError(
          'idempotency_conflict',
          'idempotency_key was already used with a different payload. Use a new key for a new operation.',
        )
      }
      if (decision.action === 'replay') {
        await audit(ctx, name, 'replayed', input)
        return envelope({ ...(decision.response as Row), replayed: true })
      }
    }

    const result = await handler(scopes)

    if (meta.action === 'write' && idempotencyKey && requestHash) {
      const { error } = await ctx.db.from('agent_idempotency_keys').insert({
        user_id: ctx.userId,
        client_id: ctx.clientId,
        idempotency_key: idempotencyKey,
        tool: name,
        request_hash: requestHash,
        response: result as Row,
      })
      // A unique-violation here means a concurrent twin request won; the
      // write already happened once, so do not fail the call.
      if (error && error.code !== '23505') console.error('mcp idempotency store failed')
    }

    const entityId =
      result && typeof result === 'object' && typeof (result as Row).id === 'string'
        ? ((result as Row).id as string)
        : undefined
    await audit(ctx, name, 'ok', input, { entityId })
    return envelope(result)
  } catch (err) {
    const mapped = mapError(err)
    const denied =
      mapped.code === 'grant_denied' ||
      mapped.code === 'scope_denied' ||
      mapped.code === 'rate_limited'
    await audit(ctx, name, denied ? 'denied' : 'error', input, { errorCode: mapped.code })
    return envelope({ error: mapped }, true)
  }
}

// ---------------------------------------------------------------------------
// Zod shapes
// ---------------------------------------------------------------------------

const id = z.uuid()
const dateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'YYYY-MM-DD')
const timeStr = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/, 'HH:MM')
const pagination = {
  limit: z.number().int().min(1).max(50).optional(),
  offset: z.number().int().min(0).max(10_000).optional(),
}
const writeMeta = { idempotency_key: z.string().min(8).max(200) }
const updateMeta = { ...writeMeta, expected_updated_at: z.string().min(1) }
const shortText = z.string().min(1).max(500)
const longText = z.string().max(50_000)

function register(
  server: any,
  ctx: McpContext,
  name: string,
  description: string,
  inputSchema: z.ZodTypeAny,
  handler: (input: Row, scopes: McpScope[]) => Promise<unknown>,
) {
  const meta = toolMeta(name)
  server.registerTool(
    name,
    {
      title: name.replaceAll('_', ' '),
      description: toolDescription(description),
      inputSchema,
      annotations: {
        readOnlyHint: meta.action === 'read',
        destructiveHint: meta.destructive,
        idempotentHint: meta.idempotentHint,
        openWorldHint: false,
      },
    },
    async (input: Row) => runTool(ctx, name, input ?? {}, (scopes) => handler(input ?? {}, scopes)),
  )
}

// ---------------------------------------------------------------------------
// Registry
// ---------------------------------------------------------------------------

export function registerKairoTools(server: any, ctx: McpContext): void {
  // -- identity / snapshot / search ----------------------------------------
  register(
    server,
    ctx,
    'whoami',
    'Return the authorizing Kairo user id, display name, timezone, this agent client_id, and granted scopes.',
    z.object({}),
    async (_input, scopes) => {
      const { data } = await ctx.db
        .from('user_profiles')
        .select('id,display_name,timezone')
        .eq('id', ctx.userId)
        .maybeSingle()
      return {
        user_id: ctx.userId,
        display_name: data?.display_name ?? null,
        timezone: data?.timezone ?? null,
        client_id: ctx.clientId,
        scopes,
      }
    },
  )

  register(
    server,
    ctx,
    'get_today_snapshot',
    "Summarize one day (default today, UTC): tasks, agenda blocks, daily record, unprocessed inbox, active goals, and finance totals. Sections are included only for granted read scopes.",
    z.object({ date: dateStr.optional() }),
    async (input, scopes) => {
      const date = optionalDate(input.date, 'date') ?? new Date().toISOString().slice(0, 10)
      const out: Row = { date }
      if (hasScope(scopes, 'tasks:read')) {
        out.tasks = (
          await listRows(ctx, 'tasks', {
            limit: 50,
            orderBy: 'date',
            ascending: true,
            apply: (q) => q.eq('date', date),
          })
        ).items
      }
      if (hasScope(scopes, 'agenda:read')) {
        out.agenda_blocks = (
          await listRows(ctx, 'agenda_blocks', {
            limit: 50,
            orderBy: 'start_time',
            ascending: true,
            apply: (q) => q.eq('date', date),
          })
        ).items
      }
      if (hasScope(scopes, 'daily:read')) {
        const { data } = await ctx.db
          .from('daily_records')
          .select(COLUMNS.daily_records)
          .eq('user_id', ctx.userId)
          .eq('date', date)
          .is('deleted_at', null)
          .maybeSingle()
        out.daily_record = data ?? null
      }
      if (hasScope(scopes, 'inbox:read')) {
        out.inbox_unprocessed = (
          await listRows(ctx, 'inbox_items', {
            limit: 20,
            orderBy: 'captured_at',
            apply: (q) => q.eq('processed', false),
          })
        ).items
      }
      if (hasScope(scopes, 'goals:read')) {
        out.active_goals = (
          await listRows(ctx, 'goals', { limit: 20, apply: (q) => q.eq('state', 'active') })
        ).items
      }
      if (hasScope(scopes, 'finance:read')) {
        out.finance = await financeTotals(ctx, date, date)
      }
      return out
    },
  )

  register(
    server,
    ctx,
    'search_kairo',
    'Search owned tasks, notes (PIN-locked excluded), projects, books, and inbox items by text. Only domains with a granted read scope are searched.',
    z.object({ query: z.string().min(1).max(200), limit: z.number().int().min(1).max(20).optional() }),
    async (input, scopes) => {
      const term = sanitizeSearchTerm(input.query)
      const perDomain = Math.min(input.limit ?? 10, 20)
      const pattern = `%${term}%`
      const out: Row = { query: term }
      const search = async (table: string, orFilter: string) => {
        let q = ctx.db
          .from(table)
          .select(COLUMNS[table])
          .eq('user_id', ctx.userId)
          .is('deleted_at', null)
          .or(orFilter)
        if (table === 'notes') q = q.is('pin_hash', null)
        const { data, error } = await q.limit(perDomain)
        if (error) throw dbError(error)
        return (data ?? []).map((r: Row) => stripInternal(r))
      }
      if (hasScope(scopes, 'tasks:read'))
        out.tasks = await search('tasks', `title.ilike.${pattern},description.ilike.${pattern}`)
      if (hasScope(scopes, 'notes:read'))
        out.notes = await search('notes', `title.ilike.${pattern},content.ilike.${pattern}`)
      if (hasScope(scopes, 'projects:read'))
        out.projects = await search('projects', `name.ilike.${pattern},description.ilike.${pattern}`)
      if (hasScope(scopes, 'books:read'))
        out.books = await search('books', `title.ilike.${pattern},author.ilike.${pattern}`)
      if (hasScope(scopes, 'inbox:read'))
        out.inbox_items = await search('inbox_items', `text.ilike.${pattern}`)
      return out
    },
  )

  // -- tasks ---------------------------------------------------------------
  register(
    server,
    ctx,
    'list_tasks',
    'List owned tasks, optionally filtered by date, completion, or project. Paginated (max 50).',
    z.object({
      ...pagination,
      date: dateStr.optional(),
      completed: z.boolean().optional(),
      project_id: id.optional(),
    }),
    async (input) =>
      listRows(ctx, 'tasks', {
        ...input,
        orderBy: 'date',
        ascending: true,
        apply: (q) => {
          if (input.date) q = q.eq('date', input.date)
          if (input.completed !== undefined) q = q.eq('completed', input.completed)
          if (input.project_id) q = q.eq('project_id', input.project_id)
          return q
        },
      }),
  )
  register(server, ctx, 'get_task', 'Get one owned task by id.', z.object({ id }), async (input) =>
    getRow(ctx, 'tasks', input.id, 'Task'),
  )
  register(
    server,
    ctx,
    'create_task',
    'Create a task. Requires idempotency_key.',
    z.object({
      ...writeMeta,
      title: shortText,
      date: dateStr,
      description: longText.optional(),
      priority: z.number().int().min(1).max(5).optional(),
      due_date: dateStr.optional(),
      project_id: id.optional(),
      tags: z.array(z.string().max(100)).max(20).optional(),
    }),
    async (input) => {
      await assertParentOwned(ctx, 'projects', input.project_id, 'Project')
      return insertRow(
        ctx,
        'tasks',
        pick(input, ['title', 'date', 'description', 'priority', 'due_date', 'project_id', 'tags']),
      )
    },
  )
  register(
    server,
    ctx,
    'update_task',
    'Update task fields. Requires expected_updated_at from a prior read and idempotency_key.',
    z.object({
      ...updateMeta,
      id,
      title: shortText.optional(),
      description: longText.optional(),
      priority: z.number().int().min(1).max(5).optional(),
      due_date: dateStr.optional(),
      project_id: id.nullable().optional(),
      kanban_status: z.enum(['backlog', 'todo', 'in_progress', 'done']).optional(),
      tags: z.array(z.string().max(100)).max(20).optional(),
    }),
    async (input) => {
      await assertParentOwned(ctx, 'projects', input.project_id, 'Project')
      return updateRow(
        ctx,
        'tasks',
        input.id,
        'Task',
        input.expected_updated_at,
        pick(input, ['title', 'description', 'priority', 'due_date', 'project_id', 'kanban_status', 'tags']),
      )
    },
  )
  register(
    server,
    ctx,
    'complete_task',
    'Mark a task completed (or reopen with completed=false). Requires expected_updated_at and idempotency_key.',
    z.object({ ...updateMeta, id, completed: z.boolean().optional() }),
    async (input) => {
      const completed = input.completed ?? true
      return updateRow(ctx, 'tasks', input.id, 'Task', input.expected_updated_at, {
        completed,
        completed_at: completed ? new Date().toISOString() : null,
        kanban_status: completed ? 'done' : 'todo',
      })
    },
  )
  register(
    server,
    ctx,
    'reschedule_task',
    'Move a task to a new date. Requires expected_updated_at and idempotency_key.',
    z.object({ ...updateMeta, id, date: dateStr }),
    async (input) =>
      updateRow(ctx, 'tasks', input.id, 'Task', input.expected_updated_at, {
        date: requireDate(input.date, 'date'),
      }),
  )
  register(
    server,
    ctx,
    'delete_task',
    'Soft-delete a task (tombstone; recoverable in Kairo trash). Hard deletion is not available to agents. Requires expected_updated_at and idempotency_key.',
    z.object({ ...updateMeta, id }),
    async (input) => {
      const current = await getRow(ctx, 'tasks', input.id, 'Task')
      assertExpectedUpdatedAt(current, input.expected_updated_at, 'Task')
      const { data, error } = await ctx.db
        .from('tasks')
        .update({ deleted_at: new Date().toISOString() })
        .eq('id', current.id)
        .eq('user_id', ctx.userId)
        .eq('updated_at', current.updated_at)
        .is('deleted_at', null)
        .select('id,deleted_at,updated_at')
        .maybeSingle()
      if (error) throw dbError(error)
      if (!data) throw new McpToolError('conflict', 'Task changed concurrently. Re-read and retry.')
      return { id: data.id, deleted_at: data.deleted_at, soft_deleted: true }
    },
  )

  // -- inbox ---------------------------------------------------------------
  register(
    server,
    ctx,
    'list_inbox_items',
    'List owned inbox items, optionally only unprocessed. Paginated (max 50).',
    z.object({ ...pagination, processed: z.boolean().optional() }),
    async (input) =>
      listRows(ctx, 'inbox_items', {
        ...input,
        orderBy: 'captured_at',
        apply: (q) =>
          input.processed === undefined ? q : q.eq('processed', input.processed),
      }),
  )
  register(
    server,
    ctx,
    'get_inbox_item',
    'Get one owned inbox item by id.',
    z.object({ id }),
    async (input) => getRow(ctx, 'inbox_items', input.id, 'Inbox item'),
  )
  register(
    server,
    ctx,
    'capture_inbox_item',
    'Capture a thought/idea/todo into the inbox. Requires idempotency_key.',
    z.object({
      ...writeMeta,
      text: z.string().min(1).max(5000),
      type: z.enum(['thought', 'idea', 'worry', 'todo', 'other']).optional(),
    }),
    async (input) => insertRow(ctx, 'inbox_items', pick(input, ['text', 'type'])),
  )
  register(
    server,
    ctx,
    'process_inbox_item',
    'Mark an inbox item processed as handled, or convert it to a task/note in the same call. Requires expected_updated_at and idempotency_key.',
    z.object({
      ...updateMeta,
      id,
      processed_to: z.enum(['task', 'note', 'handled']),
      task_date: dateStr.optional(),
    }),
    async (input) => {
      const item = await getRow(ctx, 'inbox_items', input.id, 'Inbox item')
      assertExpectedUpdatedAt(item, input.expected_updated_at, 'Inbox item')
      let created: Row | null = null
      if (input.processed_to === 'task') {
        created = await insertRow(ctx, 'tasks', {
          title: String(item.text).slice(0, 500),
          date: input.task_date ?? new Date().toISOString().slice(0, 10),
          from_inbox_id: item.id,
        })
      } else if (input.processed_to === 'note') {
        created = await insertRow(ctx, 'notes', {
          title: String(item.text).slice(0, 200),
          content: String(item.text),
          date: new Date().toISOString().slice(0, 10),
        })
      }
      const updated = await updateRow(ctx, 'inbox_items', input.id, 'Inbox item', input.expected_updated_at, {
        processed: true,
        processed_at: new Date().toISOString(),
        processed_to: input.processed_to,
      })
      return { inbox_item: updated, created }
    },
  )

  // -- notes (PIN-locked excluded) ------------------------------------------
  register(
    server,
    ctx,
    'list_notes',
    'List owned notes. PIN-locked notes are never included. Paginated (max 50).',
    z.object({ ...pagination, folder: z.string().max(200).optional(), pinned: z.boolean().optional() }),
    async (input) =>
      listRows(ctx, 'notes', {
        ...input,
        apply: (q) => {
          if (input.folder) q = q.eq('folder', input.folder)
          if (input.pinned !== undefined) q = q.eq('pinned', input.pinned)
          return q
        },
      }),
  )
  register(
    server,
    ctx,
    'get_note',
    'Get one owned note by id. PIN-locked notes are not available to agents.',
    z.object({ id }),
    async (input) => getRow(ctx, 'notes', input.id, 'Note'),
  )
  register(
    server,
    ctx,
    'create_note',
    'Create a note. Requires idempotency_key.',
    z.object({
      ...writeMeta,
      title: shortText,
      content: longText.optional(),
      date: dateStr.optional(),
      folder: z.string().max(200).optional(),
      pinned: z.boolean().optional(),
    }),
    async (input) =>
      insertRow(ctx, 'notes', {
        title: input.title,
        content: input.content ?? '',
        date: input.date ?? new Date().toISOString().slice(0, 10),
        ...(input.folder ? { folder: input.folder } : {}),
        ...(input.pinned !== undefined ? { pinned: input.pinned } : {}),
        word_count: countWords(input.content ?? ''),
      }),
  )
  register(
    server,
    ctx,
    'append_note',
    'Append text to a note (PIN-locked notes excluded). Requires expected_updated_at and idempotency_key.',
    z.object({ ...updateMeta, id, text: z.string().min(1).max(20_000) }),
    async (input) => {
      const note = await getRow(ctx, 'notes', input.id, 'Note')
      const content = `${note.content ?? ''}${note.content ? '\n\n' : ''}${input.text}`
      if (content.length > 200_000) {
        throw new McpToolError('invalid_input', 'Note would exceed the maximum length.')
      }
      return updateRow(ctx, 'notes', input.id, 'Note', input.expected_updated_at, {
        content,
        word_count: countWords(content),
      })
    },
  )
  register(
    server,
    ctx,
    'update_note',
    'Update note title/content/folder/pinned (PIN-locked notes excluded; PIN cannot be set or removed by agents). Requires expected_updated_at and idempotency_key.',
    z.object({
      ...updateMeta,
      id,
      title: shortText.optional(),
      content: longText.optional(),
      folder: z.string().max(200).optional(),
      pinned: z.boolean().optional(),
    }),
    async (input) => {
      const patch = pick(input, ['title', 'content', 'folder', 'pinned'])
      if (typeof patch.content === 'string') patch.word_count = countWords(patch.content)
      return updateRow(ctx, 'notes', input.id, 'Note', input.expected_updated_at, patch)
    },
  )

  // -- agenda --------------------------------------------------------------
  register(
    server,
    ctx,
    'list_agenda_blocks',
    'List owned agenda blocks, optionally for one date. Paginated (max 50).',
    z.object({ ...pagination, date: dateStr.optional() }),
    async (input) =>
      listRows(ctx, 'agenda_blocks', {
        ...input,
        orderBy: 'start_time',
        ascending: true,
        apply: (q) => (input.date ? q.eq('date', input.date) : q),
      }),
  )
  register(
    server,
    ctx,
    'get_agenda_block',
    'Get one owned agenda block by id.',
    z.object({ id }),
    async (input) => getRow(ctx, 'agenda_blocks', input.id, 'Agenda block'),
  )
  const agendaShape = {
    date: dateStr,
    start_time: timeStr,
    end_time: timeStr,
    description: shortText,
    all_day: z.boolean().optional(),
  }
  register(
    server,
    ctx,
    'create_agenda_block',
    'Create an agenda time block. Requires idempotency_key.',
    z.object({ ...writeMeta, ...agendaShape }),
    async (input) => {
      validateAgendaTimes(input)
      return insertRow(ctx, 'agenda_blocks', {
        date: input.date,
        start_time: requireTime(input.start_time, 'start_time'),
        end_time: requireTime(input.end_time, 'end_time'),
        description: input.description,
        all_day: input.all_day ?? false,
      })
    },
  )
  register(
    server,
    ctx,
    'update_agenda_block',
    'Update an agenda block. Requires expected_updated_at and idempotency_key.',
    z.object({
      ...updateMeta,
      id,
      date: dateStr.optional(),
      start_time: timeStr.optional(),
      end_time: timeStr.optional(),
      description: shortText.optional(),
      all_day: z.boolean().optional(),
    }),
    async (input) => {
      const current = await getRow(ctx, 'agenda_blocks', input.id, 'Agenda block')
      validateAgendaTimes({ ...current, ...pick(input, ['start_time', 'end_time', 'all_day']) })
      const patch = pick(input, ['date', 'description', 'all_day'])
      if (input.start_time) patch.start_time = requireTime(input.start_time, 'start_time')
      if (input.end_time) patch.end_time = requireTime(input.end_time, 'end_time')
      return updateRow(ctx, 'agenda_blocks', input.id, 'Agenda block', input.expected_updated_at, patch)
    },
  )

  // -- goals ---------------------------------------------------------------
  register(
    server,
    ctx,
    'list_goals',
    'List owned goals/habits, optionally by state. Paginated (max 50).',
    z.object({
      ...pagination,
      state: z.enum(['active', 'paused', 'completed', 'abandoned']).optional(),
    }),
    async (input) =>
      listRows(ctx, 'goals', {
        ...input,
        apply: (q) => (input.state ? q.eq('state', input.state) : q),
      }),
  )
  register(server, ctx, 'get_goal', 'Get one owned goal by id.', z.object({ id }), async (input) =>
    getRow(ctx, 'goals', input.id, 'Goal'),
  )
  register(
    server,
    ctx,
    'log_goal_progress',
    'Log a progress event for a goal. Requires idempotency_key.',
    z.object({
      ...writeMeta,
      goal_id: id,
      value: z.number().finite().min(-1_000_000_000).max(1_000_000_000),
      event_type: z.enum(['add', 'subtract', 'complete']).optional(),
      date: dateStr.optional(),
      note: z.string().max(2000).optional(),
    }),
    async (input) => {
      await assertParentOwned(ctx, 'goals', input.goal_id, 'Goal')
      const { data, error } = await ctx.db
        .from('goal_events')
        .insert({
          user_id: ctx.userId,
          goal_id: input.goal_id,
          event_type: input.event_type ?? 'add',
          value: input.value,
          date: input.date ?? new Date().toISOString().slice(0, 10),
          note: input.note ?? null,
        })
        .select('id,user_id,goal_id,event_type,value,date,note,created_at,updated_at')
        .single()
      if (error) throw dbError(error)
      return data
    },
  )
  register(
    server,
    ctx,
    'log_habit',
    'Log (or update) a habit check-in for a date. Requires idempotency_key.',
    z.object({
      ...writeMeta,
      goal_id: id,
      date: dateStr.optional(),
      value: z.number().finite().min(0).max(1_000_000).optional(),
      note: z.string().max(2000).optional(),
    }),
    async (input) => {
      await assertParentOwned(ctx, 'goals', input.goal_id, 'Goal')
      const { data, error } = await ctx.db
        .from('habit_logs')
        .upsert(
          {
            user_id: ctx.userId,
            goal_id: input.goal_id,
            date: input.date ?? new Date().toISOString().slice(0, 10),
            value: input.value ?? 1,
            note: input.note ?? null,
          },
          { onConflict: 'goal_id,date' },
        )
        .select('id,user_id,goal_id,date,value,note,created_at,updated_at')
        .single()
      if (error) throw dbError(error)
      return data
    },
  )

  // -- daily ---------------------------------------------------------------
  register(
    server,
    ctx,
    'get_daily_record',
    'Get the daily record for a date (default today, UTC), or null.',
    z.object({ date: dateStr.optional() }),
    async (input) => {
      const date = input.date ?? new Date().toISOString().slice(0, 10)
      const { data, error } = await ctx.db
        .from('daily_records')
        .select(COLUMNS.daily_records)
        .eq('user_id', ctx.userId)
        .eq('date', date)
        .is('deleted_at', null)
        .maybeSingle()
      if (error) throw dbError(error)
      return data ?? null
    },
  )
  register(
    server,
    ctx,
    'list_daily_records',
    'List daily records in a date range. Paginated (max 50).',
    z.object({ ...pagination, from: dateStr.optional(), to: dateStr.optional() }),
    async (input) =>
      listRows(ctx, 'daily_records', {
        ...input,
        orderBy: 'date',
        apply: (q) => {
          if (input.from) q = q.gte('date', input.from)
          if (input.to) q = q.lte('date', input.to)
          return q
        },
      }),
  )
  register(
    server,
    ctx,
    'upsert_daily_record',
    'Create or update the daily record for a date. If a record already exists, expected_updated_at is required. Requires idempotency_key.',
    z.object({
      ...writeMeta,
      date: dateStr,
      expected_updated_at: z.string().optional(),
      mood: z.number().int().min(1).max(5).optional(),
      energy_am: z.number().int().min(1).max(5).optional(),
      energy_pm: z.number().int().min(1).max(5).optional(),
      intent: z.string().max(2000).optional(),
      journal: longText.optional(),
      win_of_day: z.string().max(280).optional(),
      went_well: z.string().max(5000).optional(),
      do_differently: z.string().max(5000).optional(),
      tomorrow_focus: z.string().max(2000).optional(),
      gratitude: z.array(z.string().max(500)).max(20).optional(),
      morning_complete: z.boolean().optional(),
      evening_complete: z.boolean().optional(),
    }),
    async (input) => {
      const fields = pick(input, [
        'mood', 'energy_am', 'energy_pm', 'intent', 'journal', 'win_of_day',
        'went_well', 'do_differently', 'tomorrow_focus', 'gratitude',
        'morning_complete', 'evening_complete',
      ])
      const { data: existing, error } = await ctx.db
        .from('daily_records')
        .select(COLUMNS.daily_records)
        .eq('user_id', ctx.userId)
        .eq('date', input.date)
        .is('deleted_at', null)
        .maybeSingle()
      if (error) throw dbError(error)
      if (!existing) return insertRow(ctx, 'daily_records', { date: input.date, ...fields })
      return updateRow(ctx, 'daily_records', existing.id, 'Daily record', input.expected_updated_at, fields)
    },
  )

  // -- finance -------------------------------------------------------------
  register(
    server,
    ctx,
    'list_finance_transactions',
    'List owned finance transactions, optionally by date range/type/category. Paginated (max 50).',
    z.object({
      ...pagination,
      from: dateStr.optional(),
      to: dateStr.optional(),
      type: z.enum(['expense', 'income', 'adjustment']).optional(),
      category: z.string().max(100).optional(),
    }),
    async (input) =>
      listRows(ctx, 'transactions', {
        ...input,
        orderBy: 'date',
        apply: (q) => {
          if (input.from) q = q.gte('date', input.from)
          if (input.to) q = q.lte('date', input.to)
          if (input.type) q = q.eq('type', input.type)
          if (input.category) q = q.eq('category', input.category)
          return q
        },
      }),
  )
  register(
    server,
    ctx,
    'get_finance_transaction',
    'Get one owned finance transaction by id.',
    z.object({ id }),
    async (input) => getRow(ctx, 'transactions', input.id, 'Transaction'),
  )
  register(
    server,
    ctx,
    'finance_summary',
    'Income/expense totals by category for a date range (amounts as stored; no currency conversion).',
    z.object({ from: dateStr, to: dateStr }),
    async (input) => financeTotals(ctx, requireDate(input.from, 'from'), requireDate(input.to, 'to')),
  )
  const txShape = {
    date: dateStr,
    type: z.enum(['expense', 'income', 'adjustment']),
    amount: z.number().finite().positive().max(1_000_000_000),
    category: z.string().min(1).max(100),
    method: z.string().min(1).max(100),
    description: z.string().max(2000).optional(),
    wallet_id: id.optional(),
    notes: z.string().max(2000).optional(),
  }
  register(
    server,
    ctx,
    'create_finance_transaction',
    'Record a finance transaction. This only records data in Kairo; it never moves money. Requires idempotency_key.',
    z.object({ ...writeMeta, ...txShape }),
    async (input) => {
      if (input.wallet_id) await assertWalletOwned(ctx, input.wallet_id)
      return insertRow(
        ctx,
        'transactions',
        pick(input, ['date', 'type', 'amount', 'category', 'method', 'description', 'wallet_id', 'notes']),
      )
    },
  )
  register(
    server,
    ctx,
    'update_finance_transaction',
    'Update a finance transaction. Requires expected_updated_at and idempotency_key.',
    z.object({
      ...updateMeta,
      id,
      date: dateStr.optional(),
      type: z.enum(['expense', 'income', 'adjustment']).optional(),
      amount: z.number().finite().positive().max(1_000_000_000).optional(),
      category: z.string().min(1).max(100).optional(),
      method: z.string().min(1).max(100).optional(),
      description: z.string().max(2000).optional(),
      wallet_id: id.nullable().optional(),
      notes: z.string().max(2000).optional(),
    }),
    async (input) => {
      if (input.wallet_id) await assertWalletOwned(ctx, input.wallet_id)
      return updateRow(
        ctx,
        'transactions',
        input.id,
        'Transaction',
        input.expected_updated_at,
        pick(input, ['date', 'type', 'amount', 'category', 'method', 'description', 'wallet_id', 'notes']),
      )
    },
  )

  // -- books ---------------------------------------------------------------
  register(
    server,
    ctx,
    'list_books',
    'List owned books, optionally by status. Paginated (max 50).',
    z.object({
      ...pagination,
      status: z.enum(['to-read', 'reading', 'finished', 'abandoned']).optional(),
    }),
    async (input) =>
      listRows(ctx, 'books', {
        ...input,
        apply: (q) => (input.status ? q.eq('status', input.status) : q),
      }),
  )
  register(server, ctx, 'get_book', 'Get one owned book by id.', z.object({ id }), async (input) =>
    getRow(ctx, 'books', input.id, 'Book'),
  )
  register(
    server,
    ctx,
    'update_book_progress',
    'Update reading progress/status/rating/reflection for a book. Requires expected_updated_at and idempotency_key.',
    z.object({
      ...updateMeta,
      id,
      current_page: z.number().int().min(0).max(100_000).optional(),
      total_pages: z.number().int().min(1).max(100_000).optional(),
      status: z.enum(['to-read', 'reading', 'finished', 'abandoned']).optional(),
      rating: z.number().int().min(1).max(5).optional(),
      reflection: z.string().max(10_000).optional(),
      started_at: dateStr.optional(),
      finished_at: dateStr.optional(),
    }),
    async (input) => {
      const patch = pick(input, [
        'current_page', 'total_pages', 'status', 'rating', 'reflection', 'started_at', 'finished_at',
      ])
      if (patch.status === 'finished' && !patch.finished_at) {
        patch.finished_at = new Date().toISOString().slice(0, 10)
      }
      return updateRow(ctx, 'books', input.id, 'Book', input.expected_updated_at, patch)
    },
  )

  // -- projects ------------------------------------------------------------
  register(
    server,
    ctx,
    'list_projects',
    'List owned projects. Paginated (max 50).',
    z.object({ ...pagination, archived: z.boolean().optional() }),
    async (input) =>
      listRows(ctx, 'projects', {
        ...input,
        apply: (q) => (input.archived === undefined ? q : q.eq('archived', input.archived)),
      }),
  )
  register(
    server,
    ctx,
    'get_project',
    'Get one owned project by id.',
    z.object({ id }),
    async (input) => getRow(ctx, 'projects', input.id, 'Project'),
  )
  register(
    server,
    ctx,
    'create_project',
    'Create a project. Requires idempotency_key.',
    z.object({
      ...writeMeta,
      name: shortText,
      description: z.string().max(5000).optional(),
      color: z.string().max(50).optional(),
    }),
    async (input) => insertRow(ctx, 'projects', pick(input, ['name', 'description', 'color'])),
  )
  register(
    server,
    ctx,
    'update_project',
    'Update a project (including archiving). Requires expected_updated_at and idempotency_key.',
    z.object({
      ...updateMeta,
      id,
      name: shortText.optional(),
      description: z.string().max(5000).optional(),
      color: z.string().max(50).optional(),
      archived: z.boolean().optional(),
    }),
    async (input) =>
      updateRow(
        ctx,
        'projects',
        input.id,
        'Project',
        input.expected_updated_at,
        pick(input, ['name', 'description', 'color', 'archived']),
      ),
  )
}

// ---------------------------------------------------------------------------
// Misc helpers
// ---------------------------------------------------------------------------

function countWords(text: string): number {
  return text.trim() ? text.trim().split(/\s+/).length : 0
}

function validateAgendaTimes(input: Row): void {
  if (input.all_day) return
  const start = requireTime(input.start_time, 'start_time')
  const end = requireTime(input.end_time, 'end_time')
  if (end <= start) {
    throw new McpToolError('invalid_input', 'end_time must be after start_time (or set all_day).')
  }
}

async function assertWalletOwned(ctx: McpContext, walletId: unknown): Promise<void> {
  const uuid = requireUuid(walletId, 'wallet_id')
  const { data, error } = await ctx.db
    .from('wallets')
    .select('id,user_id,deleted_at')
    .eq('id', uuid)
    .eq('user_id', ctx.userId)
    .maybeSingle()
  if (error) throw dbError(error)
  assertOwned(data, ctx.userId, 'Wallet')
  assertNotDeleted(data, 'Wallet')
}

async function financeTotals(ctx: McpContext, from: string, to: string) {
  const { data, error } = await ctx.db
    .from('transactions')
    .select('type,amount,category')
    .eq('user_id', ctx.userId)
    .is('deleted_at', null)
    .gte('date', from)
    .lte('date', to)
    .limit(1001)
  if (error) throw dbError(error)
  const rows = (data ?? []) as Row[]
  const byCategory: Record<string, { income: number; expense: number }> = {}
  let income = 0
  let expense = 0
  for (const row of rows.slice(0, 1000)) {
    const amount = Number(row.amount) || 0
    const cat = String(row.category ?? 'other')
    byCategory[cat] ??= { income: 0, expense: 0 }
    if (row.type === 'income') {
      income += amount
      byCategory[cat].income += amount
    } else if (row.type === 'expense') {
      expense += amount
      byCategory[cat].expense += amount
    }
  }
  return {
    from,
    to,
    income,
    expense,
    net: income - expense,
    by_category: byCategory,
    transaction_count: Math.min(rows.length, 1000),
    truncated: rows.length > 1000,
  }
}
