// OAuth 2.1 consent page for MCP agents.
//
// Supabase Auth (the authorization server) redirects here — Site URL +
// authorization_url_path (/oauth/consent) — with ?authorization_id=…
// This page: requires a signed-in Kairo session, loads the authorization
// details, lets the user pick Kairo permission groups, writes the
// agent_grants row, then approve/deny via supabase.auth.oauth.* and follows
// the returned redirect_url back to the agent.
//
// Coordinator wiring: add a public route for /oauth/consent (NOT behind
// AuthGuard — this page handles signed-out state itself) and set
// the Supabase Auth Site URL + Authorization Path to match. See
// docs/mcp/SETUP.md.

import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Bot, Loader2, ShieldCheck } from 'lucide-react'
import clsx from 'clsx'
import { supabase } from '../../lib/supabase'
import { useAppStore } from '../../store/useAppStore'
import { ALL_SCOPES, DEFAULT_SCOPES, READ_ONLY_SCOPES, type McpScope } from '../../lib/mcp/scopes'
import { mcpStrings } from '../../lib/mcp/i18n'
import { ScopePicker } from '../../lib/mcp/ScopePicker'
import { upsertAgentGrant } from '../../lib/mcp/grants'

interface ConsentDetails {
  authorization_id: string
  redirect_uri: string
  client: { id: string; name: string; uri: string; logo_uri: string }
  user: { id: string; email: string }
  scope: string
}

type Phase =
  | { kind: 'loading' }
  | { kind: 'missing' }
  | { kind: 'signed-out' }
  | { kind: 'error'; message: string }
  | { kind: 'ready'; details: ConsentDetails }

export function OAuthConsentPage() {
  const [params] = useSearchParams()
  const authorizationId = params.get('authorization_id')
  const locale = useAppStore((state) => state.locale)
  const t = mcpStrings(locale)
  const [phase, setPhase] = useState<Phase>({ kind: 'loading' })
  const [scopes, setScopes] = useState<McpScope[]>(DEFAULT_SCOPES)
  const [busy, setBusy] = useState<'approve' | 'deny' | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    async function load() {
      if (!authorizationId) {
        setPhase({ kind: 'missing' })
        return
      }
      const { data: sessionData } = await supabase.auth.getSession()
      if (cancelled) return
      if (!sessionData.session) {
        // Preserve the flow across sign-in; coordinator may also teach
        // SignInPage to honor ?redirect= (see docs/mcp/BLOCKERS.md).
        sessionStorage.setItem(
          'kairo:oauth-consent-return',
          `/oauth/consent?authorization_id=${encodeURIComponent(authorizationId)}`,
        )
        setPhase({ kind: 'signed-out' })
        return
      }
      const { data, error } = await supabase.auth.oauth.getAuthorizationDetails(authorizationId)
      if (cancelled) return
      if (error || !data) {
        setPhase({ kind: 'error', message: t.loadError })
        return
      }
      if ('redirect_url' in data) {
        // Already consented: Auth auto-approved, go straight back.
        window.location.assign(data.redirect_url)
        return
      }
      setPhase({ kind: 'ready', details: data as ConsentDetails })
    }
    void load()
    return () => {
      cancelled = true
    }
    // t is derived from locale; reloading on locale change would refetch
    // the authorization, so it is intentionally not a dependency.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authorizationId])

  async function decide(approve: boolean) {
    if (phase.kind !== 'ready' || !authorizationId || busy) return
    setActionError(null)
    if (approve && scopes.length === 0) {
      setActionError(t.noScopesSelected)
      return
    }
    setBusy(approve ? 'approve' : 'deny')
    try {
      if (approve) {
        // Grant first: a token must never exist without a Kairo grant row.
        await upsertAgentGrant({
          userId: phase.details.user.id,
          clientId: phase.details.client.id,
          clientName: phase.details.client.name || null,
          scopes,
        })
        const { data, error } = await supabase.auth.oauth.approveAuthorization(authorizationId)
        if (error || !data?.redirect_url) throw error ?? new Error('no redirect')
        window.location.assign(data.redirect_url)
      } else {
        const { data, error } = await supabase.auth.oauth.denyAuthorization(authorizationId)
        if (error || !data?.redirect_url) throw error ?? new Error('no redirect')
        window.location.assign(data.redirect_url)
      }
    } catch {
      setActionError(approve ? t.approveError : t.denyError)
      setBusy(null)
    }
  }

  const preset = (next: McpScope[]) => setScopes(next)
  const isReadOnly =
    scopes.length === READ_ONLY_SCOPES.length &&
    READ_ONLY_SCOPES.every((s) => scopes.includes(s))
  const isFull = scopes.length === ALL_SCOPES.length

  return (
    <main className="min-h-dvh bg-bg px-4 py-10 text-text">
      <div className="mx-auto w-full max-w-lg rounded-2xl border border-border/70 bg-surface p-6 shadow-card">
        <div className="mb-4 flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-full bg-accent-dim text-accent">
            <Bot size={20} aria-hidden />
          </span>
          <h1 className="font-display text-xl font-semibold">{t.consentTitle}</h1>
        </div>

        {phase.kind === 'loading' && (
          <p className="flex items-center gap-2 text-sm text-text-secondary" role="status">
            <Loader2 size={16} className="animate-spin" aria-hidden /> {t.loading}
          </p>
        )}
        {phase.kind === 'missing' && <p className="text-sm text-text-secondary">{t.missingAuthorization}</p>}
        {phase.kind === 'error' && (
          <p className="text-sm text-danger" role="alert">
            {phase.message}
          </p>
        )}
        {phase.kind === 'signed-out' && (
          <div className="space-y-4">
            <p className="text-sm text-text-secondary">{t.signInRequired}</p>
            <Link
              to={`/signin?redirect=${encodeURIComponent(
                `/oauth/consent?authorization_id=${authorizationId ?? ''}`,
              )}`}
              className="inline-block rounded-full bg-accent px-5 py-2 text-sm font-medium text-bg"
            >
              {t.signIn}
            </Link>
          </div>
        )}

        {phase.kind === 'ready' && (
          <div className="space-y-5">
            <div className="space-y-1 text-sm">
              <p>{t.consentIntro(phase.details.client.name || phase.details.client.id)}</p>
              <p className="text-text-secondary">{t.consentSignedInAs(phase.details.user.email)}</p>
              <p className="break-all text-text-secondary">
                {t.consentRedirect}{' '}
                <span className="font-mono text-xs">{phase.details.redirect_uri}</span>
              </p>
              {phase.details.scope && (
                <p className="text-text-secondary">
                  {t.consentRequestedScopes}{' '}
                  <span className="font-mono text-xs">{phase.details.scope}</span>
                </p>
              )}
            </div>

            <div className="flex gap-2" role="group" aria-label={t.consentTitle}>
              <button
                type="button"
                onClick={() => preset([...READ_ONLY_SCOPES])}
                aria-pressed={isReadOnly}
                className={clsx(
                  'rounded-full px-4 py-1.5 text-xs font-medium',
                  isReadOnly ? 'bg-accent text-bg' : 'bg-surface-2 text-text-secondary border border-border/80',
                )}
              >
                {t.presetReadOnly}
              </button>
              <button
                type="button"
                onClick={() => preset([...ALL_SCOPES])}
                aria-pressed={isFull}
                className={clsx(
                  'rounded-full px-4 py-1.5 text-xs font-medium',
                  isFull ? 'bg-accent text-bg' : 'bg-surface-2 text-text-secondary border border-border/80',
                )}
              >
                {t.presetFull}
              </button>
              {!isReadOnly && !isFull && (
                <span className="rounded-full bg-accent px-4 py-1.5 text-xs font-medium text-bg">
                  {t.presetCustom}
                </span>
              )}
            </div>

            <ScopePicker scopes={scopes} onChange={setScopes} strings={t} disabled={busy !== null} />

            <p className="flex gap-2 text-xs text-text-secondary">
              <ShieldCheck size={16} className="shrink-0 text-success" aria-hidden />
              {t.consentNever}
            </p>

            {actionError && (
              <p className="text-sm text-danger" role="alert">
                {actionError}
              </p>
            )}

            <div className="flex gap-3">
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => void decide(true)}
                className="flex-1 rounded-full bg-accent px-5 py-2.5 text-sm font-semibold text-bg disabled:opacity-50"
              >
                {busy === 'approve' ? t.approving : t.approve}
              </button>
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => void decide(false)}
                className="flex-1 rounded-full border border-border bg-surface-2 px-5 py-2.5 text-sm font-medium text-text disabled:opacity-50"
              >
                {busy === 'deny' ? t.denying : t.deny}
              </button>
            </div>
          </div>
        )}
      </div>
    </main>
  )
}

export default OAuthConsentPage
