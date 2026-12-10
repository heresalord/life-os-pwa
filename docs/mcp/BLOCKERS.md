# Kairo MCP blockers & open questions

1. **Not run against a live Supabase stack.** No local Docker/Supabase CLI
   run, staging project, or production access was used in this slice.
   The Edge Function, migration, consent flow, and client handshake need
   staging verification (see `DEPLOYMENT.md`). In particular:
   - `@modelcontextprotocol/server@^2.0.0` `registerTool` config shape
     (`inputSchema` as a zod object, `annotations`) and
     `createMcpHandler` behavior in the Edge runtime.
   - `ctx.userClaims` / `ctx.jwtClaims.client_id` field names in
     `@supabase/server@1` (per its auth-modes docs).
   - `ctx.supabase.auth.getUser()` works with the middleware-scoped client.
   - supabase-js `auth.oauth.*` against the enabled OAuth server
     (types verified locally against installed `@supabase/supabase-js`).
2. **Route/settings wiring is coordinator-owned** (this slice could not
   modify `App.tsx`/`SettingsPage`): `/oauth/consent` public route,
   Connected Agents in Settings, `SignInPage ?redirect=` handling.
3. **`client_id` claim assumption** for first-party vs OAuth JWTs must be
   verified on staging; grant-mutation RLS depends on it.
4. **Direct-PostgREST scope bypass** (`SECURITY.md` limitation 1) needs a
   product/security decision + follow-up RLS migration before production.
5. **P0 audit findings** gate production enablement regardless of MCP
   readiness.
6. **Schema drift**: repo migrations may not match production
   (`updated_at`/`deleted_at`/`pin_hash`/unique constraints assumed).
7. **`last_used_at`** stays null until a narrow RPC is added.
8. **Bulk/destructive/financial confirmation UX** (plan Phase 5) is not
   implemented: writes are single-row, soft-delete only, and finance tools
   only record data. Revisit if bulk tools are added.
9. **Online-first interplay**: MCP writes land in Supabase; clients pick
   them up via Realtime invalidation/refetch. There is no offline queue,
   so no queued-edit conflicts; note edits use optimistic-concurrency
   checks. Verify multi-device behavior on staging.
