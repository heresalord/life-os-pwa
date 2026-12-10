# Kairo MCP security model

## Principles

1. **User-authorized, scoped, revocable, audited, RLS-bound.** Every tool
   runs with a Supabase client scoped to the authorizing user. There is no
   service-role client anywhere in `supabase/functions/mcp/` —
   `ctx.supabaseAdmin` is never touched.
2. **No generic access.** Only named domain tools with zod-validated inputs
   and column allowlists. No raw SQL, no arbitrary table/column access.
3. **Owned data only (v1).** Handlers assert `row.user_id = caller` even
   where legacy sharing policies would allow more, until sharing
   authorization is redesigned (see `docs/overhaul/audits/`).
4. **Fail closed.** Missing/invalid token, missing `client_id`, missing /
   revoked / expired grant, unknown scope, rate-limit RPC failure, and
   grant-lookup failure all deny.

## Controls

| Threat | Control |
| --- | --- |
| Unauthenticated access | `withSupabase({auth:'user'})` JWKS verification (ES256/RS256; HS256 rejected) + `auth.getUser()` revalidation; 401 + `WWW-Authenticate` challenge |
| First-party session token used as agent | JWT must carry OAuth `client_id` claim, else 403 |
| Agent widening its own permissions | `agent_grants` mutation RLS requires a first-party session (no `client_id` claim); consent/settings only |
| Over-broad access | Per-domain read/write scopes in `agent_grants`, checked per tool call; consent defaults to read-only |
| Revocation lag | Grant re-read every request; revoke = `revoked_at` + `auth.oauth.revokeGrant()` |
| Cross-user access | RLS + explicit ownership asserts + parent-ownership checks (project/wallet/goal) |
| PIN-locked notes | Excluded from list/search/get/write; `pin_hash` never returned (selected only to detect lock, then stripped) |
| Destructive writes | Soft-delete only (tasks); no hard delete, no account/security/friends/messaging tools |
| Replay / duplicate writes | Required `idempotency_key`; SHA-256 request hash; same key + different payload = conflict; stored response replayed |
| Lost-update conflicts (offline sync) | `expected_updated_at` required for updates, enforced with atomic compare-and-swap on `updated_at` |
| Abuse / runaway agents | Fixed-window rate limits per user+client+tool (reads 120/min, writes 30/min) via atomic Postgres RPC |
| Prompt injection via user content | Tool descriptions + every result envelope mark Kairo content as untrusted data, not instructions |
| Sensitive data in logs | Audit summaries contain field names/ids/dates only — never titles, bodies, amounts, emails, or hashes; DB errors are mapped to generic messages |
| Oversized responses | Pagination clamped to 50, search capped per domain, finance summary capped at 1000 rows with `truncated` flag |

## Known limitations (read before enabling)

1. **Direct PostgREST access.** An OAuth access token *is* a user token
   (role `authenticated`). An agent that bypasses MCP and calls PostgREST
   directly is bound by RLS (own rows only) but **not** by Kairo scopes or
   the PIN-note exclusion, because existing domain-table policies don't
   distinguish agent tokens. Mitigation path: a follow-up migration adding
   `agent_scope_allows('<domain>:<action>')` (helper already shipped) and
   `pin_hash is null` conditions to domain policies for agent callers.
   That touches every domain table and needs its own review + two-user
   tests, so it is deliberately not in this slice. Until then, treat MCP
   scopes as enforced at the MCP layer, and only enable for users/clients
   you trust with user-level API access.
2. **Verify the `client_id` claim assumption on staging**: first-party
   session JWTs must have no `client_id` claim, OAuth tokens must carry
   one. If that differs, grant-mutation RLS and the 403 gate need rework.
3. **`last_used_at` is not updated** by the function (agent tokens can't
   update `agent_grants`, by design). Needs a narrow security-definer RPC
   if wanted.
4. **Audit/idempotency rows are user-writable** via PostgREST (own rows).
   An agent could forge its own audit entries or pre-claim idempotency
   keys. Acceptable for v1 (own-data only); tighten with the same
   first-party/agent policy split if audit integrity becomes a requirement.
5. **Schema assumptions**: `updated_at`/`deleted_at` on all domain tables
   (sync-v2 migration), `notes.pin_hash`, `habit_logs` unique
   `(goal_id, date)`, `daily_records` unique `(user_id, date)`. Verify
   against the live/staging schema — repo state may differ from production.
6. **P0 audit findings still gate production**: tracked secrets/signing
   material, publicly executable internal RPCs, sharing self-grant, etc.
   (`docs/overhaul/audits/SECURITY_SUPABASE_MCP.md`). MCP must not go to
   production before those are fixed and two-user RLS tests pass.
