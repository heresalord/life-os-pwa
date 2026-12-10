# Phase 0 baseline

Date: 2026-12-10
Branch: `elsa/kairo-overhaul`
Base commit: `9657b69` (`first linux changes`)

## Verified baseline

- Existing tests: **12 passed, 0 failed**.
- TypeScript: `tsc --noEmit` passed.
- ESLint: **0 errors, 151 warnings across 56 files**.
  - 98 explicit-`any` warnings.
  - 34 React set-state-in-effect warnings.
  - 6 exhaustive-deps warnings.
  - 4 static-components warnings.
  - 3 purity warnings.
  - 3 React Refresh export warnings.
  - 3 unused eslint-disable directives.
- Vite production build: passed.
  - Main `index` JavaScript chunk: about **767 kB minified / 229 kB gzip**.
  - PWA precache: **130 entries / about 2.09 MB**.
  - Build warns about chunks larger than 500 kB and stale Browserslist data.
- `npm ci` could not complete in this VM because npm attempted a forbidden `chown` operation. Dependencies were installed with Bun for local verification; `bun.lock` was removed so the repository package manager remains npm.

## Critical security findings

Secret values were not read or copied into this report.

1. `.env` is tracked in the public repository even though `.gitignore` lists it. Variable names present include `VAPID_PRIVATE_KEY`, so this must be treated as a real private-key exposure until proven otherwise.
2. `android/lifeos.keystore.b64` is tracked in the public repository.
3. The Android GitHub workflow contains signing credential material in plaintext. Values are intentionally omitted here.
4. `just in case.txt` is tracked and has not been opened during this audit. Its contents and sensitivity need owner review.
5. Removing these files in a new commit is not sufficient remediation if they contain valid secrets. Required decisions include credential/key rotation, Android signing strategy, Git history purge, and whether the repository should become private immediately.

## French localization baseline

- Locale files contain **130 English keys and 130 French keys**, with matching key sets.
- Only **9 application files** consume `useTranslation` (excluding the i18n module itself).
- About **44 static `t()` calls** were found; 3 referenced keys are missing from both locale files: `common.back_to_today`, `common.viewing`, and `tasks.added`.
- An AST scan found approximately **1,725 hardcoded user-facing string occurrences** across 102 TSX files. This includes duplicates, fragments, and some false positives, but confirms French mode is currently only a partial shell translation.
- Date and number formatting still contains hardcoded English locale usage and `date-fns` formatting without an explicit French locale in multiple screens.
- Notification/email copy in client and Supabase functions also needs localization design, including storing or resolving each user's preferred language server-side.

French completion therefore requires more than translating the existing JSON files: product strings, accessibility labels, validation/errors, generated notifications/emails, date/number/currency formatting, pluralization, and layout QA all need coverage.

## Other baseline observations

- The app is about 43,000 lines across web, Edge Functions, and tests.
- Largest screens include Daily Log (about 2,077 lines) and Settings (about 1,622 lines).
- Temporary patch/text artifacts remain under `src/pages/settings`.
- README architecture details are stale relative to the current React/Supabase/Dexie implementation.
- Existing tests are useful but narrow; there is no broad component, permission, or end-to-end suite yet.

## Deep audit reports

- [Security, Supabase, and MCP readiness](audits/SECURITY_SUPABASE_MCP.md)
- [Functional reliability and sync](audits/FUNCTIONAL_RELIABILITY.md)
- [UI/UX, accessibility, responsive design, and French localization](audits/UI_UX_FRENCH.md)

## Immediate next steps

1. Decide the security containment path: repository visibility, credential/signing rotation, and Git history cleanup.
2. Verify live Supabase ACLs, RLS, Auth, Edge Function, cron/webhook, and migration state.
3. Begin Phase 1 with account isolation, internal RPC lockdown, sharing authorization, sync correctness, and message/email/recovery P0 fixes.
4. Add production-code integration tests, including anon/two-user/service-role permission tests.
5. Add automated i18n coverage checks so new hardcoded product strings are caught.
