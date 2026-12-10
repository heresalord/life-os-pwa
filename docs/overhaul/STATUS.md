# Kairo overhaul status

Last updated: 2026-12-10 (online-first refactor complete, local only)

Branch: `elsa/kairo-overhaul` — local commits on top of `9657b69`,
including the overnight overhaul, compact mobile UI polish (`528dc4e`),
and the online-first refactor below. Nothing pushed.

## Guardrails honored

No push, merge to `main`, deployment, production Supabase change, credential
rotation, GitHub visibility change, or Git history rewrite was performed.
Secret values in `.env`, keystore material, workflow signing values, and
`just in case.txt` were never read. All verification was local
(tests/mocks/fixtures); no production account or data was touched.

## Phases completed locally

- **Phase 0** — Plan, baseline, security/reliability/UI-French audits
  (`docs/overhaul/`).
- **Phase 1 reliability** — Account isolation (user-keyed DbProvider, legacy
  DB/queue/draft scoping, sign-out cleanup), sync correctness (protected
  blocked/failed rows, durable-disposition cursor, tombstone Trash/restore,
  coalescing without false note conflicts, metadata partial patches),
  natural-key reconciliation for daily records/habit logs, finance ledger
  deltas + validation, notifications outbox merge, deterministic
  recurring/carry-over, silent goal auto-archive removed, derived streaks,
  timezone validation/rollover, agenda recurrence exceptions/validation.
- **Phase 1 security** — Hardening migration (2,804 lines): internal email
  RPCs revoked, function ACL/search_path sweep, RPC-only sharing with hashed
  expiring codes, message idempotency/attachment guards, parent-ownership
  constraints, profile protected fields, finance atomic RPCs, recovery
  rate-limit/single-use. Edge Functions fail closed with escaping, URL
  allowlists, localized templates. Push token lifecycle/logging fixes,
  import/export validation + CSV formula neutralization, least-privilege
  pinned CI + secret-scanning workflow.
- **Phase 2** — Typed RPC boundary, localized errors, redacted logging,
  shared validation, accessible primitives, vendor bundle splitting,
  production-code tests, real `tsc -b` typecheck gate (`npm run typecheck`,
  `npm run verify`).
- **Phase 3 French + UI/UX** — Full localization: 2,098 keys en/fr with
  parity, ICU plurals/selects, central date/number/currency/relative
  formatters, account locale persistence, Monday-first calendars,
  accent-insensitive search, French decimal input, localized
  notifications/email/push/Android widgets, glossary (formal *vous*).
  Accessibility: static findings 343 → 0 (labels, icon-button names, minimum
  12px text, visible focus, no native alert/confirm — localized toast host),
  contrast/reduced-motion/touch-target foundations.
- **Phase 4/5 MCP** — Supabase Edge Function MCP server (Streamable HTTP,
  OAuth 2.1 protected-resource metadata, user-scoped RLS client, no service
  role), 41 read/controlled-write tools with scopes, idempotency keys,
  optimistic concurrency, rate limits, redacted audit log, PIN-note
  exclusion, prompt-injection notices. `/oauth/consent` page and Connected
  Agents settings tab wired. Docs in `docs/mcp/`.
- **Phase 6 QA** — see results below.

## Verification (2026-12-10, local)

- `npm test`: **75/75 pass** (baseline was 12).
- `tsc -b`: pass (root `tsc --noEmit` was previously a no-op; fixed).
- ESLint `src`: **0 errors, 151 warnings** (baseline 151; mostly
  explicit-`any` 96 and set-state-in-effect 36 — remaining Phase 2 debt).
- `npm run build`: pass. Main index chunk 333 kB minified / 101 kB gzip
  (baseline ~767/229; includes both locale catalogs). PWA precache
  102 entries / ~2.34 MB.
- `check:i18n`: en=fr=2,098 keys, 0 missing/extra/placeholder mismatches,
  23 hardcoded-string candidates (examples/placeholders/false positives).
- `check:a11y`: **0 findings** (baseline 343).

## Blockers requiring Rock / production access

1. **Rotate exposed secrets**: VAPID private key (tracked `.env`), Android
   signing material (tracked keystore + workflow values). Decide repository
   visibility and Git history purge; review `just in case.txt` sensitivity.
   Deleting files in a new commit is not sufficient.
2. **Staging verification**: apply migrations to a staging Supabase project;
   verify live RLS/grants/function ACLs, migration order, Auth settings,
   asymmetric JWT signing keys, OAuth 2.1 + dynamic client registration,
   Edge Function `verify_jwt`, cron/webhooks/Vault, storage policies.
3. **MCP known limitation** (documented in `docs/mcp/SECURITY.md`): an OAuth
   token is a user token — direct PostgREST calls bypass MCP scopes/PIN
   exclusion (RLS still confines to own rows). Needs scope-aware domain RLS
   (`agent_scope_allows()` helper shipped) or explicit acceptance before
   production enablement.
4. Deploy migrations/Edge Functions, configure GitHub Actions signing
   secrets, hosted Supabase Auth French email templates.
5. Native-speaker French review; real-device PWA/Android/push QA;
   multi-device Realtime QA; MCP Inspector + one real client end-to-end.
6. Remaining debt: 151 ESLint warnings, oversized screens not split,
   `agent_grants.last_used_at` needs a narrow RPC, regenerate DB types after
   staging migration.

## Next decisions for Rock

- Approve push of `elsa/kairo-overhaul` and PR/review flow.
- Choose secret remediation path (private repo vs rotate + history purge).
- Approve staging Supabase access for migration/MCP verification.
- Confirm credit-wallet sign semantics and French tone (*vous*) after review.

## Online-first refactor (2026-12-10, Rock's decision)

Rock: "let's stop being offline first. It's not working." Also: messaging
moved to Modules, removed from the header, unread messages surface in
Notifications.

- **Removed**: Dexie/IndexedDB data store (`src/db`), outbox + sync engine
  (`src/lib/sync.ts`, `syncHelpers.ts`), `useSyncStore`, `SyncStatusDot`,
  `useOnlineStatus`/`useHasSyncIssue` UI, global offline banner, sync
  indicators in AppShell/DesktopTopbar/DesktopSidebar/Settings/Friends,
  Settings sync-diagnostics + clear-cache sections, `dexie` +
  `dexie-react-hooks` dependencies, sync/outbox tests. Grep proof: no
  Dexie/outbox/sync-engine/offline-banner references remain in `src`
  (generic network-error copy and a recovery-key connectivity guard aside).
- **Architecture**: Supabase is the source of truth. Hooks keep their APIs
  but read/write directly via TanStack Query (`src/lib/online.ts` narrow
  table boundary, `src/lib/domainHelpers.ts` pure logic,
  `src/types/models.ts` row types). Query cache is in-memory only
  (`networkMode: 'online'`, cleared on account switch/sign-out). Realtime
  subscriptions invalidate query keys per user
  (`useRealtimeInvalidation`, mounted in AuthGuard). Failures throw and
  surface as localized toasts — nothing is queued. PWA app-shell precache
  remains; the service worker is NetworkOnly for Supabase REST, so no API
  data is served stale. Auth session, locale/theme/nav prefs, and
  user-scoped note drafts still persist locally.
- **Domains**: tasks (+recurring seeding, carry-over), notes
  (+versions/trash/search, optimistic-concurrency conflict error instead
  of conflict copies), inbox, agenda (recurrence exceptions preserved),
  daily records/habits/streaks (natural-key upserts), finance (atomic
  RPCs; new `apply_wallet_delta` migration
  `20261210_online_first.sql`, with read-modify-write fallback only if
  undeployed), goals/milestones/events, projects (+accepted shares),
  books/quotes/reading goals, settings/profile, notifications,
  messages/friends (direct, no queue), export/import (direct Supabase,
  backup schema v2; conversations no longer in full backup), global
  search, dashboard widgets, Android widget data, onboarding.
- **Messaging/notifications**: message buttons removed from mobile header
  and desktop topbar. Messages is a Module (More page, unread badge,
  pinnable via `ALL_NAV_OPTIONS`; desktop sidebar entry kept).
  Notification bell is always visible; unread messages appear as one
  synthetic "Unread messages" item linking to `/messages`, driven by
  conversation unread counts. `message.received` rows are excluded from
  the list/count to avoid double-counting (works even if the DB trigger
  is undeployed); the type has a MessageSquare meta icon regardless.
- **Copy/i18n**: network error now says nothing was saved and to retry;
  obsolete offline/sync strings removed in both locales. Parity holds at
  en=fr=2,065 keys (was 2,098 before dead-key removal). Signup password
  placeholder corrected to 12 characters.
- **Verification (local, placeholder Supabase + mocks only)**:
  `npm test` 65/65 (sync tests removed, online-helper tests added),
  `npm run typecheck` pass, `check:i18n` parity 2,065/2,065,
  `check:a11y` 0 findings, `npm run build` pass (index ~307 kB /
  ~98 kB gzip, precache 97 entries). Screenshots retaken in
  `~/workspace/your_files/kairo-preview/` (sign-in FR, dashboard, tasks,
  finance, settings, More/modules with Messages badge, notifications
  panel showing unread messages, desktop dashboard). No live Supabase
  verification — staging still required (see blockers above; apply
  `20261210_online_first.sql` with the other migrations, and verify
  natural-key unique indexes + `deleted_at`/`updated_at` columns).
- **Caveat**: existing on-device Dexie databases are not migrated by the
  online-first client. Any local-only data that never reached Supabase
  would be stranded; decide whether a rescue/export path is needed
  before shipping.
