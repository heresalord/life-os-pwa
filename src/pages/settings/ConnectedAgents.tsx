// Settings > Connected Agents: review MCP agent grants, edit permission
// groups, revoke access, and see recent agent activity.
//
// Coordinator wiring: render <ConnectedAgents /> as a section inside
// SettingsPage (or route ConnectedAgentsPage). No shared files were
// modified by this slice. See docs/mcp/SETUP.md.

import { useCallback, useEffect, useState } from 'react'
import { Bot, Check, Copy, Loader2 } from 'lucide-react'
import clsx from 'clsx'
import { useAppStore } from '../../store/useAppStore'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { formatMcpDate, mcpStrings } from '../../lib/mcp/i18n'
import { ScopePicker } from '../../lib/mcp/ScopePicker'
import type { McpScope } from '../../lib/mcp/scopes'
import {
  listAgentGrants,
  listRecentAgentActivity,
  revokeAgentGrant,
  updateAgentGrantScopes,
  type AgentAuditRow,
  type AgentGrantRow,
} from '../../lib/mcp/grants'

// Public OAuth client registered for the Muse app (PKCE, no secret).
// Shared by all Kairo users connecting from Muse; each user still
// signs in and approves their own permissions.
const MUSE_CLIENT_ID = 'dd905ee1-d15e-4ca9-a88e-8d76bd98a7aa'

function mcpServerUrl(): string {
  const base = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.replace(/\/$/, '')
  return base ? `${base}/functions/v1/mcp` : ''
}

function CopyField({ label, value, copyLabel, copiedLabel }: {
  label: string
  value: string
  copyLabel: string
  copiedLabel: string
}) {
  const [copied, setCopied] = useState(false)
  async function copy() {
    try {
      await navigator.clipboard.writeText(value)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2000)
    } catch {
      // Clipboard unavailable; the value stays visible for manual copy.
    }
  }
  return (
    <div>
      <p className="mb-1 text-xs font-medium text-text-secondary">{label}</p>
      <div className="flex items-center gap-2 rounded-xl border border-border/70 bg-bg px-3 py-2">
        <code className="min-w-0 flex-1 truncate font-mono text-xs text-text">{value}</code>
        <button
          type="button"
          onClick={() => void copy()}
          aria-label={`${copyLabel}: ${label}`}
          className="flex shrink-0 items-center gap-1 rounded-full border border-border/70 px-2.5 py-1 text-xs font-medium text-text-secondary"
        >
          {copied ? <Check size={13} aria-hidden /> : <Copy size={13} aria-hidden />}
          {copied ? copiedLabel : copyLabel}
        </button>
      </div>
    </div>
  )
}

function Steps({ title, steps }: { title: string; steps: string[] }) {
  return (
    <div>
      <h3 className="mb-1.5 text-sm font-semibold text-text">{title}</h3>
      <ol className="list-decimal space-y-1 pl-5 text-sm text-text-secondary">
        {steps.map((step) => (
          <li key={step}>{step}</li>
        ))}
      </ol>
    </div>
  )
}

export function ConnectedAgents() {
  const locale = useAppStore((state) => state.locale)
  const t = mcpStrings(locale)
  const [grants, setGrants] = useState<AgentGrantRow[] | null>(null)
  const [activity, setActivity] = useState<AgentAuditRow[]>([])
  const [drafts, setDrafts] = useState<Record<string, McpScope[]>>({})
  const [busyId, setBusyId] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [pendingRevoke, setPendingRevoke] = useState<AgentGrantRow | null>(null)

  const load = useCallback(async () => {
    try {
      const [grantRows, activityRows] = await Promise.all([
        listAgentGrants(),
        listRecentAgentActivity(20),
      ])
      setGrants(grantRows)
      setActivity(activityRows)
      setDrafts(Object.fromEntries(grantRows.map((g) => [g.id, g.scopes])))
    } catch {
      setError(t.agentsLoadError)
      setGrants([])
    }
    // t changes with locale only; refetching on locale change is harmless
    // but unnecessary, and load identity is used by the mount effect.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  async function save(grant: AgentGrantRow) {
    setBusyId(grant.id)
    setMessage(null)
    setError(null)
    try {
      await updateAgentGrantScopes(grant.id, drafts[grant.id] ?? grant.scopes)
      setMessage(t.saved)
      await load()
    } catch {
      setError(t.saveError)
    } finally {
      setBusyId(null)
    }
  }

  async function revoke(grant: AgentGrantRow) {
    setBusyId(grant.id)
    setMessage(null)
    setError(null)
    try {
      await revokeAgentGrant(grant)
      await load()
    } catch {
      setError(t.revokeError)
    } finally {
      setBusyId(null)
    }
  }

  const statusLabel = (status: AgentAuditRow['status']) =>
    status === 'ok'
      ? t.activityOk
      : status === 'denied'
        ? t.activityDenied
        : status === 'replayed'
          ? t.activityReplayed
          : t.activityError

  return (
    <section aria-label={t.agentsTitle} className="space-y-4">
      <div>
        <h2 className="font-display text-lg font-semibold text-text">{t.agentsTitle}</h2>
        <p className="mt-1 text-sm text-text-secondary">{t.agentsIntro}</p>
      </div>

      <article className="space-y-4 rounded-2xl border border-border/70 bg-surface p-4">
        <div>
          <h3 className="text-sm font-semibold text-text">{t.connectTitle}</h3>
          <p className="mt-1 text-sm text-text-secondary">{t.connectIntro}</p>
        </div>
        <CopyField label={t.serverUrlLabel} value={mcpServerUrl()} copyLabel={t.copy} copiedLabel={t.copied} />
        <Steps title={t.museTitle} steps={t.museSteps} />
        <CopyField label={t.museClientIdLabel} value={MUSE_CLIENT_ID} copyLabel={t.copy} copiedLabel={t.copied} />
        <Steps title={t.otherTitle} steps={t.otherSteps} />
        <p className="text-xs text-text-secondary">{t.connectNote}</p>
      </article>

      {message && (
        <p className="text-sm text-success" role="status">
          {message}
        </p>
      )}
      {error && (
        <p className="text-sm text-danger" role="alert">
          {error}
        </p>
      )}

      {grants === null && (
        <p className="flex items-center gap-2 text-sm text-text-secondary" role="status">
          <Loader2 size={16} className="animate-spin" aria-hidden /> {t.agentsLoading}
        </p>
      )}
      {grants !== null && grants.length === 0 && (
        <p className="text-sm text-text-secondary">{t.agentsEmpty}</p>
      )}

      {grants?.map((grant) => {
        const revoked = Boolean(grant.revoked_at)
        const draft = drafts[grant.id] ?? grant.scopes
        const dirty =
          draft.length !== grant.scopes.length ||
          draft.some((s) => !grant.scopes.includes(s))
        return (
          <article
            key={grant.id}
            className={clsx(
              'rounded-2xl border border-border/70 bg-surface p-4',
              revoked && 'opacity-60',
            )}
          >
            <header className="mb-2 flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <span className="flex h-9 w-9 items-center justify-center rounded-full bg-accent-dim text-accent">
                  <Bot size={18} aria-hidden />
                </span>
                <div>
                  <h3 className="text-sm font-semibold text-text">
                    {grant.client_name || grant.client_id}
                  </h3>
                  <p className="text-xs text-text-secondary">
                    {t.grantedOn(formatMcpDate(grant.granted_at, locale))}
                    {grant.last_used_at
                      ? ` · ${t.lastUsed(formatMcpDate(grant.last_used_at, locale))}`
                      : ''}
                    {revoked ? ` · ${t.revoked}` : ''}
                  </p>
                </div>
              </div>
              {!revoked && (
                <button
                  type="button"
                  disabled={busyId === grant.id}
                  onClick={() => setPendingRevoke(grant)}
                  className="shrink-0 rounded-full border border-danger/50 px-3 py-1.5 text-xs font-medium text-danger disabled:opacity-50"
                >
                  {busyId === grant.id ? t.revoking : t.revoke}
                </button>
              )}
            </header>

            {!revoked && (
              <>
                <ScopePicker
                  scopes={draft}
                  strings={t}
                  disabled={busyId === grant.id}
                  onChange={(next) => setDrafts((prev) => ({ ...prev, [grant.id]: next }))}
                />
                <button
                  type="button"
                  disabled={!dirty || busyId === grant.id}
                  onClick={() => void save(grant)}
                  className="mt-3 rounded-full bg-accent px-4 py-2 text-xs font-semibold text-bg disabled:opacity-40"
                >
                  {busyId === grant.id ? t.saving : t.savePermissions}
                </button>
              </>
            )}
          </article>
        )
      })}

      <div>
        <h3 className="mb-2 text-sm font-semibold text-text">{t.recentActivity}</h3>
        {activity.length === 0 ? (
          <p className="text-sm text-text-secondary">{t.activityEmpty}</p>
        ) : (
          <ul className="divide-y divide-border/60 rounded-2xl border border-border/70 bg-surface px-4">
            {activity.map((row) => (
              <li key={row.id} className="flex items-center justify-between gap-3 py-2 text-xs">
                <span className="font-mono text-text">{row.tool}</span>
                <span className="text-text-secondary">
                  {statusLabel(row.status)}
                  {row.error_code ? ` (${row.error_code})` : ''} ·{' '}
                  {formatMcpDate(row.created_at, locale)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <ConfirmDialog
        open={pendingRevoke !== null}
        onOpenChange={(open) => { if (!open) setPendingRevoke(null) }}
        title={t.revoke}
        description={pendingRevoke ? t.revokeConfirm(pendingRevoke.client_name || pendingRevoke.client_id) : undefined}
        confirmLabel={t.revoke}
        danger
        onConfirm={() => { if (pendingRevoke) void revoke(pendingRevoke) }}
      />
    </section>
  )
}

export default ConnectedAgents
