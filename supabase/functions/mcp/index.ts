// Kairo MCP server — Supabase Edge Function (Streamable HTTP, stateless).
//
// Auth model (official Supabase pattern, see docs/mcp/README.md for sources):
//   pipeline([withOAuthProtectedResource(), withSupabase({ auth: 'user' })])
// - withOAuthProtectedResource serves RFC 9728 protected-resource metadata
//   and adds the WWW-Authenticate challenge to 401s, so MCP clients discover
//   Supabase Auth as the OAuth 2.1 authorization server.
// - withSupabase({ auth: 'user' }) verifies the bearer JWT against the
//   project JWKS (asymmetric ES256/RS256 required; legacy HS256 rejected)
//   and provides ctx.supabase scoped to the authorizing user under RLS.
// - verify_jwt = false in supabase/config.toml is required so unauthenticated
//   discovery reaches this function; the middleware above is the gate.
//
// On top of that, Kairo enforces its own agent grant: the JWT must carry an
// OAuth client_id claim and an active public.agent_grants row for
// (user_id, client_id) must exist. The grant is re-read on every request so
// revocation in Settings > Connected Agents takes effect immediately.
//
// ctx.supabaseAdmin (service role) is deliberately never touched: no tool
// may bypass RLS. Excluded from v1 by design: account security/recovery,
// hard deletion, friends, message sending, PIN-locked notes, raw SQL.

import 'jsr:@supabase/functions-js/edge-runtime.d.ts'
import { pipeline } from 'npm:@supabase/middleware@1'
import { withOAuthProtectedResource, withSupabase } from 'npm:@supabase/server@1'
import { createMcpHandler, McpServer } from 'npm:@modelcontextprotocol/server@^2.0.0'
import { registerKairoTools, type McpContext } from './tools.ts'
import type { AgentGrant } from './core.ts'

const MCP_AUTH_ISSUER = Deno.env.get('MCP_AUTH_ISSUER') ?? undefined

function jsonError(status: number, code: string, message: string): Response {
  return new Response(JSON.stringify({ error: { code, message } }), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

export default {
  fetch: pipeline(
    [
      // On a custom domain the issuer stays on the project domain; set
      // MCP_AUTH_ISSUER=https://<project-ref>.supabase.co/auth/v1 then.
      // Unset (local/project URL) derives everything from forwarded headers.
      withOAuthProtectedResource(
        MCP_AUTH_ISSUER ? { authorizationServer: MCP_AUTH_ISSUER } : {},
      ),
      withSupabase({ auth: 'user' }),
    ],
    async (req, ctx) => {
      const userId: string | undefined = ctx.userClaims?.id ?? ctx.jwtClaims?.sub
      const clientId: unknown = ctx.jwtClaims?.client_id

      if (!userId) {
        return jsonError(401, 'unauthenticated', 'A valid user access token is required.')
      }
      if (typeof clientId !== 'string' || clientId.length === 0) {
        // A first-party Kairo session token is not an agent grant. Agents
        // must come through the OAuth 2.1 flow so the user consents and
        // picks permission groups on /oauth/consent.
        return jsonError(
          403,
          'missing_client_id',
          'This token was not issued to an OAuth client. Connect through the MCP OAuth flow.',
        )
      }

      // Confirm the user still exists / token is still accepted by Auth,
      // beyond local JWKS signature verification.
      const { data: userData, error: userError } = await ctx.supabase.auth.getUser()
      if (userError || !userData?.user || userData.user.id !== userId) {
        return jsonError(401, 'unauthenticated', 'The access token is no longer valid.')
      }

      const { data: grant, error: grantError } = await ctx.supabase
        .from('agent_grants')
        .select('user_id,client_id,scopes,revoked_at,expires_at')
        .eq('user_id', userId)
        .eq('client_id', clientId)
        .maybeSingle()
      if (grantError) {
        console.error('mcp grant lookup failed', grantError.code ?? 'unknown')
        return jsonError(500, 'internal', 'Grant lookup failed; failing closed.')
      }

      // Best-effort last-used stamp; never blocks the request. (RLS forbids
      // agent tokens from updating agent_grants, so this is expected to be
      // a no-op until a dedicated RPC exists — see docs/mcp/BLOCKERS.md.)
      void ctx.supabase
        .from('agent_grants')
        .update({ last_used_at: new Date().toISOString() })
        .eq('user_id', userId)
        .eq('client_id', clientId)

      const mcpContext: McpContext = {
        db: ctx.supabase,
        userId,
        clientId,
        grant: (grant as AgentGrant | null) ?? null,
      }

      const handler = createMcpHandler(
        () => {
          const server = new McpServer({ name: 'kairo', version: '0.1.0' })
          registerKairoTools(server, mcpContext)
          return server
        },
        { onerror: (error: unknown) => console.error('MCP request failed', error) },
      )
      return handler.fetch(req)
    },
  ),
}
