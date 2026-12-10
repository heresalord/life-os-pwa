// Kairo MCP permission groups shown on /oauth/consent and in
// Settings > Connected Agents.
//
// Keep in sync with supabase/functions/mcp/core.ts (MCP_DOMAINS / ALL_SCOPES)
// and the agent_grants scopes check constraint in
// supabase/migrations/20261210_mcp_agent_grants.sql. The Edge Function is
// the enforcement point; this list only drives the UI.

export const MCP_DOMAINS = [
  'tasks',
  'inbox',
  'notes',
  'agenda',
  'goals',
  'daily',
  'finance',
  'books',
  'projects',
] as const

export type McpDomain = (typeof MCP_DOMAINS)[number]
export type McpScope = `${McpDomain}:read` | `${McpDomain}:write`

export const ALL_SCOPES: McpScope[] = MCP_DOMAINS.flatMap(
  (d) => [`${d}:read`, `${d}:write`] as McpScope[],
)

export const READ_ONLY_SCOPES: McpScope[] = MCP_DOMAINS.map((d) => `${d}:read` as McpScope)

/** Default consent selection: read-only everywhere. Writes are opt-in. */
export const DEFAULT_SCOPES: McpScope[] = [...READ_ONLY_SCOPES]

export function isMcpScope(value: unknown): value is McpScope {
  return typeof value === 'string' && (ALL_SCOPES as string[]).includes(value)
}

export function sanitizeScopes(values: readonly unknown[] | null | undefined): McpScope[] {
  if (!values) return []
  const wanted = new Set(values.filter(isMcpScope))
  return ALL_SCOPES.filter((s) => wanted.has(s))
}

/** Toggle one scope; enabling write also enables read, disabling read
 *  also disables write (write implies read server-side). */
export function toggleScope(scopes: McpScope[], scope: McpScope): McpScope[] {
  const set = new Set(scopes)
  const [domain, action] = scope.split(':') as [McpDomain, 'read' | 'write']
  if (set.has(scope)) {
    set.delete(scope)
    if (action === 'read') set.delete(`${domain}:write`)
  } else {
    set.add(scope)
    if (action === 'write') set.add(`${domain}:read`)
  }
  return ALL_SCOPES.filter((s) => set.has(s))
}
