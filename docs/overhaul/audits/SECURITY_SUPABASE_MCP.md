# Security, Supabase, and MCP-readiness audit

Date: 2026-12-10
Branch: `elsa/kairo-overhaul`

Secret values were not read or copied. Findings based on repository SQL require live Supabase verification because production migration/config state may differ.

## Verdict

Kairo has the right foundations—Supabase Auth, RLS, owner-scoped personal tables, RPC-mediated social/messaging writes, server `updated_at`, tombstones, and Realtime—but it is not safe to expose through MCP yet. P0 authorization issues must be fixed and covered by anon/two-user/service-role integration tests before MCP write tools are enabled.

## P0 findings

1. **Tracked signing/private-key material**
   - `.env` is tracked and includes a `VAPID_PRIVATE_KEY` variable name.
   - `android/lifeos.keystore.b64` is tracked.
   - The Android workflow contains hardcoded signing passwords.
   - `just in case.txt` is tracked; sensitivity unknown and contents not opened.
   - CI checks out private material before executing dependencies and lacks least-privilege workflow permissions/action pinning.
   - Remediation requires rotation, secret-store migration, history cleanup with approval, and secret scanning. Deleting files in a new commit is insufficient.

2. **Internal email RPCs may be publicly executable**
   - `get_user_email(uuid)` and `dispatch_email(uuid, text, jsonb)` are `SECURITY DEFINER` without explicit revocation from `PUBLIC`, `anon`, and `authenticated` in the migration.
   - If live ACLs match the repo, email disclosure and Kairo-branded email abuse may be possible.
   - Audit every function ACL and `search_path`; move internal helpers to a private schema or grant only to service role.

3. **Sharing authorization can be self-granted**
   - `shared_items` insert policy checks sender identity but not item ownership, recipient difference, initial pending status, or recipient email.
   - Update policy does not restrict mutable columns.
   - Accepted shares grant access to projects/tasks/inbox items; project recipient update may permit ownership transfer through `projects.user_id`.
   - Share codes are short, non-expiring, not recipient-bound, not atomically redeemed, and have a direct-table client fallback.
   - Replace direct writes with ownership-verifying, atomic, expiring, revocable, rate-limited RPCs and hashed high-entropy codes.

4. **Message idempotency can disclose another conversation**
   - `send_message` uses client UUID conflict update/return without verifying existing row sender/conversation.
   - A known message UUID from another conversation may return its body/attachment.
   - Also validate `reply_to`, prohibit client-created system messages, schema-validate attachments, cap pagination, rate-limit, and avoid full message previews in notifications.

5. **`send-email` fails open and allows template injection**
   - If the service key env var is missing, any non-empty Authorization header is accepted.
   - Variables are substituted into HTML without escaping and can override app/action URLs.
   - Fail closed, use a dedicated internal signing secret, escape by context, allowlist action routes, schema-validate payloads, and minimize logs/errors.

6. **Recovery/account actions lack abuse controls and reauthentication**
   - Recovery endpoint lacks visible CAPTCHA, rate limiting, lockout, audit/alerting, single-use phrase rotation, and explicit session revocation.
   - Recovery-key replacement, password change, and account deletion do not consistently require recent reauthentication.
   - Password policy is inconsistent and no MFA flow was found.

## P1 findings

- Child-table RLS checks child `user_id` but often not referenced-parent ownership. This enables cross-user integrity pollution; note-version flooding may prune another user's versions.
- Direct profile updates can bypass username reservation/throttle RPC rules and protected fields.
- Note PIN is a UI gate, not encryption: plaintext remains in Supabase/Dexie/search/export, PIN hashing is unsalted SHA-256, and locked-note menus expose duplicate/export/copy/PIN removal.
- Push endpoints/tokens can remain registered to multiple accounts; sign-out cleanup is inconsistent; tokens are logged/returned; notification URLs are not allowlisted; payload field mismatch likely breaks Web Push click routing.
- Notification pipeline is incomplete/inconsistent; cron calls do not match `send-push` requirements; internal service-role material may be stored in a config table; scheduled work lacks pagination/batching.
- Local sign-out cleanup is inconsistent across Dexie, profile cache, drafts, recovery state, widgets, and push registrations. Android backup is enabled and widgets persist sensitive summaries.
- Schema/deployment state is not reproducible: overlapping monolith/migrations, non-timestamped migration names, no versioned Supabase config, stale generated types, unpinned Edge dependencies, and manual cron/Vault setup.
- Import/export lacks sufficient schema/size validation and CSV formula-injection neutralization.
- Many fields lack length/quota limits; logging can include identifiers, recipients, payloads, and push tokens.

## MCP requirements

- Use the authorizing user's OAuth token and RLS; never expose service role to MCP clients.
- Add agent grants keyed by user and OAuth `client_id`, with domain/action scopes enforced in MCP and, where feasible, RPCs/RLS.
- Exclude recovery, account deletion, password/email changes, friends, message sending, hard deletes, PIN-locked notes, push tokens, and raw SQL/table access from v1.
- Use validated domain tools rather than generic CRUD.
- Require idempotency keys and optimistic concurrency (`expected_updated_at` or version), especially because offline outbox rows can overwrite server/MCP changes.
- Soft-delete only.
- Add user-visible audit/activity, revocation, rate limits, quotas, and prompt-injection controls.
- Initially operate only on owned data until sharing authorization and shared-data sync are redesigned.

## Live verification required

- Actual RLS policies, grants, column privileges, function ACLs/search paths, and migration order.
- Deployed Edge Function versions and `verify_jwt` settings.
- Auth settings: confirmation, password policy, CAPTCHA, MFA, redirects, session lifetimes, JWT signing, OAuth/dynamic registration.
- Cron/webhooks/Vault secret names and whether internal config contains service-role material.
- Realtime publication/replica identity, storage buckets/policies, Supabase advisors, and abuse logs.

## Recommended order

1. Rotate exposed secrets/signing material and lock down CI.
2. Revoke internal RPCs and audit all function ACLs/search paths.
3. Redesign sharing authorization/redemption.
4. Fix message idempotency/attachment validation.
5. Fail-close/escape email and harden recovery/account actions.
6. Add two-user RLS/RPC integration tests.
7. Fix parent ownership, profile fields, PIN-note bypasses, and push lifecycle.
8. Reconcile migrations/config/types.
9. Build read-only MCP, then writes domain by domain.
