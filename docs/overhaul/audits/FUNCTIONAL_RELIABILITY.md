# Functional and reliability audit

Date: 2026-12-10
Branch: `elsa/kairo-overhaul`
Base commit: `9657b69`

No files were modified by the audit and no secret values were read.

## Executive summary

The largest risks are systemic sync/account-isolation issues rather than isolated UI bugs:

1. Account switching can briefly expose or write through the previous user's local database.
2. Legacy database/offline-queue migration is not user-scoped.
3. Sequential offline note edits can manufacture false conflict copies.
4. Note metadata actions can overwrite newer content.
5. Blocked/skipped sync rows can be overwritten or permanently skipped by delta cursor advancement.
6. Tombstone sync breaks Trash/restore.
7. Wallet balances and transfers are not concurrency-safe or atomic.
8. Daily records and habit logs collide with server natural-key uniqueness constraints.
9. Notifications bypass the outbox, so offline read/delete actions can resurrect.
10. Timezone handling mixes profile, device, UTC, and calendar-date bases.
11. Denormalized streaks, balances, and scores can become stale or diverge.

Existing sync tests largely reimplement or simulate production logic instead of importing `src/lib/sync.ts` or exercising the SQL RPC, so they cannot catch key regressions.

## P0 confirmed bugs

### Account isolation

- `DbProvider` does not reset database/migration state when `userId` changes and is not keyed by user.
- Children can render with the previous database while the new one initializes.
- Global sync active user/database/promises/pending keys/Realtime state are not fully cleared on stop; restarting can leave Realtime attached to the previous user/database.
- Profile fetching lacks a user/generation guard.
- Legacy `LifeOSDB` records and the global legacy offline queue migrate into whichever user opens first, potentially contaminating another account and overwriting newer records.

### Notes and sync conflicts

- Two sequential offline edits to one note can create a false conflict copy because the second edit's client base timestamp is older than the server timestamp assigned to the first synced edit.
- Restore/pin/folder/PIN operations enqueue stale full rows without a base version, allowing metadata actions to overwrite newer content.
- Blocked outbox rows are excluded from pending-row protection, so pull/Realtime can overwrite unsynced work.
- Delta cursor advances past skipped server rows, so those updates may never be reconsidered.
- Pull/Realtime deletes tombstoned Dexie rows, removing deleted notes from Trash and preventing restore.
- Forced retry can join an existing drain and fail to retry newly unblocked rows.
- Update/delete sync does not verify affected row counts; partial patches can become incomplete upserts.

### Finance integrity

- Wallet balance adjustment reads a balance, computes an absolute replacement, and full-row upserts it. Concurrent devices can lose updates.
- Transfers are two independent mutations without a shared ID or atomic server operation; partial completion creates/destroys money.
- Credit-wallet sign semantics appear inconsistent between transaction adjustment and net-worth calculation; product intent must be confirmed.
- Cross-currency transfers/totals lack an FX policy.
- Money uses floating-point numbers rather than integer minor units/decimal arithmetic.

### Natural-key collisions

- Daily records are unique by `(user_id, date)` and habit logs by `(goal_id, date)`, but offline devices generate different UUIDs.
- Generic sync upserts by primary key, so the second device can become permanently blocked and duplicate local rows can remain.

## P1 confirmed bugs

- Recurring-task seeding can overwrite completion, be blocked by an unrelated same-title task or tombstone, and may not run promptly after template creation/sync.
- Carry-over uses random IDs and device-local guards, so concurrent devices can duplicate tasks; multi-day absence is not handled.
- Notifications fetch only the latest 50, delete older local rows, and perform offline read/delete outside the outbox; actions can resurrect and older unread items can disappear locally.
- Active goals silently auto-archive after 30 days without edits, including long-term/future goals.
- Habit streaks are denormalized and become stale; unscheduled check-ins can inflate streaks; last-check-in can be wrong.
- Saved timezone is not reliably hydrated on new devices; selected date does not roll over at midnight; onboarding accepts invalid free-text timezones.
- Calendar dates mix UTC, device-local, and app-local bases across books, goals, projects, notes, finance, and agenda.
- Note editor can clear drafts before mutation success, miss tag/toolbar-only saves due to stale dirty state, reset during remote updates, and store drafts/folders without user scoping or sync.
- Agenda recurrence lacks occurrence exceptions, includes non-matching anchor dates, can delete a whole series from one occurrence, and silently rejects invalid times.
- Push registration can miss token events and reports success despite Supabase errors; sign-out token cleanup is missing.
- Sync invalidation and optimistic rollback are incomplete; optimistic IDs can collide.

## P2 calculation and validation issues

- Finance: negative adjustments cannot be edited, negative fees are not rejected in logic, budgets omit future-dated in-period expenses, category matching is inconsistent, budget currency is not applied, and balance adjustment is stale/non-atomic.
- Goals: average progress mishandles subtract events, percentages can go negative, and zero targets are treated as one.
- Monthly recurrence anchored on the 29th–31st skips short months; product behavior needs explicit specification.
- Realtime hard-delete delivery depends on production replica identity/filtering and needs verification.
- Full-row last-writer-wins remains a systemic conflict risk across tasks, agenda, projects, books, settings, wallets, and goals.

## Recommended fix order

1. Account isolation: key database provider by user; reset DB/profile/sync state; scope legacy migration/local storage by user.
2. Sync correctness: protect blocked rows, fix cursor advancement, retain tombstones for Trash, verify affected rows, and add production-code integration tests.
3. Natural-key reconciliation for daily records and habit logs.
4. Notes: coalesce queued edits or make base-version chaining server-aware; require bases/partial patches for metadata.
5. Finance: atomic transfer/balance RPCs or ledger-derived balances; clarify credit/currency semantics.
6. Notifications: outbox-backed read/delete or server-authoritative reconciliation without deleting older local rows.
7. Recurring/carry-over: insert-if-absent seeding, deterministic carry-over IDs, immediate invalidation.
8. Dates: hydrate/validate profile timezone, midnight rollover, canonical calendar-date/instant helpers.
9. Goals/agenda: remove silent auto-archive, derive streaks from logs, add agenda occurrence exceptions or clearer series semantics.
10. State/push: complete invalidation/rollback and fix registration/error handling.
