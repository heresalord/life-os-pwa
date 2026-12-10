# Kairo MCP deployment checklist (staging first; production needs approval)

Nothing here has been executed. Each production step needs Rock's explicit
approval per `docs/overhaul/PLAN.md`.

## Coordinator integration (code)

- [ ] Route `/oauth/consent` → `OAuthConsentPage` as a **public** route
      (not behind AuthGuard/DbProvider; it handles signed-out itself).
- [ ] Render `ConnectedAgents` in Settings (or route `ConnectedAgentsPage`,
      e.g. `/settings/connected-agents`) and add a nav entry.
- [ ] Teach `SignInPage` to honor `?redirect=` (consent page also stashes
      the return path in `sessionStorage['kairo:oauth-consent-return']`).
- [ ] Optionally fold `src/lib/mcp/i18n.ts` strings into
      `src/i18n/locales/{en,fr}.json`.
- [ ] After the migration reaches staging, regenerate DB types
      (`npm run types:supabase`) and drop the untyped client in
      `src/lib/mcp/grants.ts`.
- [ ] No new npm dependencies for the frontend. Edge Function deps are
      pinned via `npm:` specifiers in the function itself
      (`@modelcontextprotocol/server@^2.0.0`, `@supabase/server@1`,
      `@supabase/middleware@1`, `zod@^4.3.6`) — verify exact versions
      resolve in the Edge runtime on staging.

## Supabase dashboard (staging, then production with approval)

- [ ] Confirm JWT signing keys are asymmetric (ES256/RS256):
      Authentication → JWT Signing Keys. Legacy HS256 is rejected by
      `withSupabase({auth:'user'})`.
- [ ] Authentication → URL Configuration: Site URL = HTTPS origin serving
      `/oauth/consent`.
- [ ] Authentication → OAuth Server: enable OAuth 2.1 server, set
      Authorization Path `/oauth/consent`, enable Dynamic Client
      Registration (review registered clients periodically).
- [ ] Reconcile `supabase/config.toml` with live settings before any
      `supabase config push` — the committed file is example-safe/local
      and would overwrite hosted auth settings if pushed blindly.
- [ ] Apply `20261210_mcp_agent_grants.sql` to staging; verify RLS with
      anon / user A / user B / agent-token tests, including: agent token
      cannot insert/update `agent_grants`; first-party session can;
      `agent_check_rate_limit` denies anon.
- [ ] Verify `client_id` claim presence/absence (OAuth vs first-party JWT).
- [ ] Verify domain schema assumptions (`updated_at`/`deleted_at`,
      `pin_hash`, unique constraints) against staging.
- [ ] Deploy function: `supabase functions deploy mcp`
      (`verify_jwt=false` comes from config.toml). Custom domain only:
      set secret `MCP_AUTH_ISSUER=https://<project-ref>.supabase.co/auth/v1`.
- [ ] Smoke test: 401 + `WWW-Authenticate` unauthenticated; metadata doc;
      MCP Inspector OAuth flow; `whoami`; read-only grant cannot write;
      revoke → next call denied; PIN-locked note invisible; cross-user id
      returns not-found; idempotent replay; stale `expected_updated_at`
      conflicts; rate limit trips.
- [ ] Connect one real client (Claude Code / Cursor) end-to-end.

## Production gate

- [ ] P0 findings in `docs/overhaul/audits/SECURITY_SUPABASE_MCP.md` fixed
      (secret rotation/history, internal RPC ACLs, sharing authorization,
      send-email fail-open, recovery abuse controls).
- [ ] Decision on the direct-PostgREST limitation (`SECURITY.md` §1):
      ship scope-aware domain RLS, or explicitly accept user-level token
      access for connected agents.
- [ ] Rock's explicit approval to enable OAuth + deploy.
