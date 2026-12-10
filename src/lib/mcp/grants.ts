// Data access for agent grants / audit, used by /oauth/consent and
// Settings > Connected Agents.
//
// agent_grants / agent_audit_log are not in the generated Database type yet
// (regenerate with `npm run types:supabase` after the migration is applied
// to a staging project), hence the untyped client below. RLS restricts all
// of this to the signed-in user, and grant mutation to first-party sessions.

import { supabase } from '../supabase'
import { sanitizeScopes, type McpScope } from './scopes'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any

export interface AgentGrantRow {
  id: string
  user_id: string
  client_id: string
  client_name: string | null
  scopes: McpScope[]
  granted_at: string
  updated_at: string
  revoked_at: string | null
  expires_at: string | null
  last_used_at: string | null
}

export interface AgentAuditRow {
  id: string
  client_id: string
  tool: string
  action: 'read' | 'write'
  status: 'ok' | 'error' | 'denied' | 'replayed'
  error_code: string | null
  created_at: string
}

const GRANT_COLUMNS =
  'id,user_id,client_id,client_name,scopes,granted_at,updated_at,revoked_at,expires_at,last_used_at'

function normalizeGrant(row: Record<string, unknown>): AgentGrantRow {
  return { ...(row as unknown as AgentGrantRow), scopes: sanitizeScopes(row.scopes as string[]) }
}

export async function listAgentGrants(): Promise<AgentGrantRow[]> {
  const { data, error } = await db
    .from('agent_grants')
    .select(GRANT_COLUMNS)
    .order('granted_at', { ascending: false })
  if (error) throw error
  return (data ?? []).map(normalizeGrant)
}

/**
 * Create/refresh the grant for (current user, OAuth client). Called from
 * the consent page BEFORE supabase.auth.oauth.approveAuthorization(), so a
 * token is never issued without a Kairo grant row; if approval then fails,
 * the row is harmless (no token exists) and re-consent overwrites it.
 * Re-consent also clears a previous revocation.
 */
export async function upsertAgentGrant(input: {
  userId: string
  clientId: string
  clientName?: string | null
  scopes: McpScope[]
}): Promise<void> {
  const { error } = await db.from('agent_grants').upsert(
    {
      user_id: input.userId,
      client_id: input.clientId,
      client_name: input.clientName ?? null,
      scopes: sanitizeScopes(input.scopes),
      revoked_at: null,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'user_id,client_id' },
  )
  if (error) throw error
}

export async function updateAgentGrantScopes(grantId: string, scopes: McpScope[]): Promise<void> {
  const { error } = await db
    .from('agent_grants')
    .update({ scopes: sanitizeScopes(scopes), updated_at: new Date().toISOString() })
    .eq('id', grantId)
  if (error) throw error
}

/**
 * Revoke in Kairo first (the MCP function re-reads agent_grants per request,
 * so this alone cuts access immediately), then revoke the OAuth grant in
 * Supabase Auth so refresh tokens die too. Auth revocation failure is
 * reported but does not undo the Kairo-side revocation.
 */
export async function revokeAgentGrant(grant: AgentGrantRow): Promise<{ authRevoked: boolean }> {
  const { error } = await db
    .from('agent_grants')
    .update({ revoked_at: new Date().toISOString(), updated_at: new Date().toISOString() })
    .eq('id', grant.id)
  if (error) throw error
  const { error: authError } = await supabase.auth.oauth.revokeGrant({
    clientId: grant.client_id,
  })
  return { authRevoked: !authError }
}

export async function listRecentAgentActivity(limit = 20): Promise<AgentAuditRow[]> {
  const { data, error } = await db
    .from('agent_audit_log')
    .select('id,client_id,tool,action,status,error_code,created_at')
    .order('created_at', { ascending: false })
    .limit(Math.min(Math.max(limit, 1), 50))
  if (error) throw error
  return (data ?? []) as AgentAuditRow[]
}
