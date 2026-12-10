# Kairo overhaul and MCP plan

Status: approved by Rock on 2026-12-10. Work happens on `elsa/kairo-overhaul`.

## Guardrails

- No direct work on `main`.
- Separate approval is required before pushing, merging, changing production Supabase, deploying, rotating production credentials, or rewriting Git history.
- MCP access must be user-authorized, scoped, revocable, audited, and constrained by Supabase Row Level Security.
- No raw SQL or unrestricted table access through MCP.
- French mode must be fully French across product UI, accessibility labels, system-generated messages, dates, numbers, notifications, and emails. User-authored content remains unchanged.

## Phase 0 — Baseline and security containment

- Establish branch, dependency, test, type-check, lint, and build baselines.
- Audit repository secrets, Supabase/RLS/Edge Functions, sync, functional reliability, UI/UX, accessibility, and French localization.
- Produce a prioritized findings report and decide credential rotation/history cleanup.

## Phase 1 — Bugs and reliability

- Reproduce and fix confirmed defects across auth, offline sync, dates/timezones, recurring tasks, finance, goals/habits, notes, agenda, projects, social/messaging, notifications, PWA, and Capacitor.
- Add regression tests for confirmed bugs.

## Phase 2 — Architecture hardening

- Reduce unsafe typing in critical paths.
- Split oversized screens and consolidate domain validation.
- Standardize errors, logging, sync diagnostics, and user-facing failure states.
- Expand unit, integration, permission, sync, and end-to-end coverage.
- Refresh stale architecture and setup documentation.

## Phase 3 — UI/UX and complete French localization

- Establish a coherent design system and elevate mobile, tablet, and desktop experiences.
- Improve dashboard hierarchy, navigation, quick capture, sheets/dialogs, feedback, empty/loading/error/offline states, motion, and accessibility.
- Replace hardcoded product strings with typed translation keys.
- Localize dates, times, numbers, currencies, relative time, pluralization, validation, notifications, emails, PWA metadata where feasible, and accessibility text.
- Verify French layouts at multiple viewport sizes; longer French copy must not clip or overflow.

## Phase 4 — MCP foundation

- Add a remote Streamable HTTP MCP server as a Supabase Edge Function.
- Use Supabase Auth OAuth 2.1 with dynamic client registration.
- Add Kairo-hosted OAuth consent and Connected Agents settings.
- Add permission groups, revocation, rate limits, idempotency, and agent audit logs.
- Run every tool as the authorizing user under RLS; never expose a service-role key to clients.

## Phase 5 — MCP tools

- Start with read-only tools: identity, today snapshot, search, tasks, agenda, notes, goals, daily log, finance summaries/transactions, books, and projects.
- Add controlled write tools for tasks, inbox, notes, agenda, goals/habits, daily logs, finance, books, and projects.
- Exclude account security, recovery keys, hard deletion, friend management, and message sending from the first release.
- Require preview/confirmation for bulk, destructive, financial, or otherwise sensitive operations where the client flow supports it.

## Phase 6 — Integration QA and release preparation

- Test MCP Inspector and compatible AI clients.
- Test authorization, denial, expiry, revocation, cross-user isolation, insufficient permissions, prompt-injection resistance, offline propagation, and conflicts.
- Run regression, accessibility, performance, PWA, and Android checks.
- Prepare staging verification, migrations, deployment instructions, and user connection documentation.
- Production deployment only after explicit approval.
