# Kairo

Kairo is a calm, mobile-first, online-first personal operating system for tasks, daily logs, finance, goals, habits, notes, agenda, books, projects, inbox capture, friends, and messages. It is available as a PWA and through Capacitor on Android.

## Stack

- React 19, TypeScript, Vite, React Router
- Tailwind CSS 4, Radix primitives, Lucide icons
- TanStack Query and Zustand for server/client state
- Supabase Auth, PostgreSQL, Row Level Security, Realtime, and Edge Functions
- Workbox PWA service worker and Capacitor Android shell
- English/French localization with ICU-style plurals/selects and locale formatters

## Local development

Prerequisites: Node.js 20+ and a Supabase project you control. Do not point local development at production data.

```bash
cp .env.example .env.local
# Fill only the VITE_ public values in .env.local.
npm install
npm run dev
```

Database setup is migration-based. Review `supabase/migrations/` in timestamp order and apply them to a disposable/staging Supabase project first. The legacy `supabase_schema.sql` is retained for historical reference and should not be treated as the complete production schema.

Server-only secrets belong in Supabase Edge Function secrets or GitHub Actions secrets. Never commit `.env`, private keys, signing keystores, or service-role keys.

## Checks

```bash
npm test
npm run check:i18n
npx tsc --noEmit
npx eslint src
npm run build
```

`npm run verify` runs type-checking, ESLint, i18n parity/missing-key checks, and a production build.

## Architecture

- Supabase is the source of truth: reads and writes go directly through
  TanStack Query, with Realtime invalidation per user. There is no local
  database or offline queue — without a connection, operations fail
  visibly and can be retried.
- Soft deletes (`deleted_at`) power Trash/restore flows.
- Supabase RLS is the authorization boundary. Client code must never use a service-role key.
- MCP access, when deployed, runs as the authorizing user through OAuth and scoped agent grants; see `docs/mcp/` when present.
- French mode localizes product UI, accessibility labels, dates/numbers/currencies, notifications, and emails. User-authored content remains unchanged.

## Overhaul status

The current overhaul plan, audits, and progress live in `docs/overhaul/`. Production deployment, credential rotation, Git history cleanup, and production Supabase changes require explicit owner approval.

## License

MIT

