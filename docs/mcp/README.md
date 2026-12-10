# Kairo MCP server

Remote Streamable HTTP MCP server so AI agents (Claude, ChatGPT, Cursor,
VS Code, MCP Inspector, …) can read and — only with explicit per-domain
permission — write a user's Kairo data, as that user, under RLS.

**Status: implemented locally, not deployed.** No production Supabase,
OAuth, or deployment change has been made. See `BLOCKERS.md` and
`DEPLOYMENT.md` before enabling anything.

## Architecture

```
MCP client ──401 + WWW-Authenticate──▶ discovers protected-resource metadata
           ──OAuth 2.1 + PKCE + dynamic client registration──▶ Supabase Auth
           ──redirect──▶ Kairo /oauth/consent (user picks permission groups,
                          agent_grants row written, then approveAuthorization)
           ──Bearer access token (client_id claim)──▶ Edge Function `mcp`
                                                        ├─ withOAuthProtectedResource()
                                                        ├─ withSupabase({auth:'user'})  (JWKS verify, RLS client)
                                                        ├─ agent_grants check (per request)
                                                        ├─ rate limit RPC + idempotency + audit
                                                        └─ tools (owned rows only)
```

- `supabase/functions/mcp/index.ts` — pipeline, token/user/client validation.
- `supabase/functions/mcp/tools.ts` — 41 tools, column allowlists, guards.
- `supabase/functions/mcp/core.ts` — pure scope/grant/validation/idempotency/
  audit logic, unit-tested under Node (`tests/mcp.test.ts`).
- `supabase/migrations/20261210_mcp_agent_grants.sql` — `agent_grants`,
  `agent_audit_log`, `agent_idempotency_keys`, `agent_rate_limits` + RLS +
  `agent_check_rate_limit()` / `agent_scope_allows()` RPCs.
- `src/pages/oauth/OAuthConsentPage.tsx` — consent UI (route wiring pending).
- `src/pages/settings/ConnectedAgents.tsx` — grants, permission editing,
  revocation, recent activity (settings wiring pending).
- `src/lib/mcp/` — scope mirror, en/fr strings, grant data access.

Supabase's own OAuth scopes are OIDC scopes (`openid`/`email`/`profile`/
`phone`), so Kairo permission groups (`tasks:read`, `finance:write`, … for
tasks/inbox/notes/agenda/goals/daily/finance/books/projects) live in
`agent_grants` and are enforced by the Edge Function on every call. Default
consent selection is read-only; `write` implies `read` in the same domain.

## Tools

Reads: `whoami`, `get_today_snapshot`, `search_kairo`, list/get for tasks,
inbox, notes, agenda, goals, daily records, finance transactions (+
`finance_summary`), books, projects. Paginated, max 50/page.

Writes (all require `idempotency_key`; updates also `expected_updated_at`):
create/update/complete/reschedule/soft-delete tasks, inbox capture/process,
notes create/append/update, agenda create/update, goal progress + habit
log, daily upsert, finance transaction create/update, book progress,
project create/update.

Excluded by design: account security/recovery, hard deletion, friends,
message sending, PIN-locked notes (never listed/searched/read/written),
raw SQL / generic table access, push tokens, sharing management.

## Local setup (staging/local only)

Prereqs: Supabase CLI ≥ 2.117.0, Deno, Docker, Node ≥ 20.

1. `supabase start` (uses `supabase/config.toml`: OAuth server on,
   authorization path `/oauth/consent`, dynamic registration on,
   `[functions.mcp] verify_jwt = false`).
2. Apply migrations: `supabase migration up` (includes the agent migration).
3. Run the frontend (`npm run dev`, http://localhost:5173) once the
   coordinator has wired the `/oauth/consent` route.
4. `supabase functions serve mcp` → endpoint
   `http://127.0.0.1:54321/functions/v1/mcp`.
5. Verify discovery: unauthenticated `POST` returns `401` with
   `WWW-Authenticate: Bearer resource_metadata="…"`, and
   `GET /functions/v1/mcp/oauth-protected-resource` returns the RFC 9728
   document pointing at `{origin}/auth/v1`.
6. Connect MCP Inspector (Streamable HTTP, same URL), sign in, approve on
   the consent page, call `whoami` / `list_tasks`.

Note: `withSupabase({auth:'user'})` verifies JWTs against the project JWKS
and rejects legacy HS256 tokens — the project must use asymmetric signing
keys (ES256/RS256).

## Client connection examples

Server URL (hosted): `https://<project-ref>.supabase.co/functions/v1/mcp`
— that URL is the only configuration clients need; OAuth discovery,
dynamic registration, and consent happen automatically.

- Claude Code: `claude mcp add --transport http kairo <url>`, then `/mcp`
  → authenticate.
- Claude / ChatGPT: Settings → Connectors → Add custom connector → paste
  URL (ChatGPT needs developer mode + public HTTPS).
- Cursor: `.cursor/mcp.json` → `{"mcpServers":{"kairo":{"url":"<url>"}}}`
- VS Code: `.vscode/mcp.json` → `{"servers":{"kairo":{"type":"http","url":"<url>"}}}`

## Sources (researched 2026-12-10)

- Supabase, *Deploy MCP servers* (official guide: `createMcpHandler`,
  `withOAuthProtectedResource` + `withSupabase({auth:'user'})`,
  `verify_jwt=false`, client table):
  https://supabase.com/docs/guides/ai-tools/byo-mcp
- Supabase, *Getting Started with OAuth 2.1 Server* (dashboard steps,
  authorization path, `supabase.auth.oauth.*`, `client_id` claim):
  https://supabase.com/docs/guides/auth/oauth-server/getting-started
- Supabase, *OAuth 2.1 Flows* (PKCE, scopes, token claims):
  https://supabase.com/docs/guides/auth/oauth-server/oauth-flows
- `@supabase/server` MCP + auth-modes docs (`ctx.userClaims`,
  `ctx.jwtClaims`, RFC 9728 metadata path, custom-domain issuer):
  https://github.com/supabase/server/blob/HEAD/docs/mcp.md
  https://github.com/supabase/server/blob/HEAD/docs/auth-modes.md
- MCP TypeScript SDK v2, WebStandard Streamable HTTP transport:
  https://ts.sdk.modelcontextprotocol.io/v2/api/@modelcontextprotocol/server/server/streamableHttp.html
