import clsx from 'clsx'
import { MCP_DOMAINS, toggleScope, type McpScope } from './scopes'
import type { McpStrings } from './i18n'

interface ScopePickerProps {
  scopes: McpScope[]
  onChange: (scopes: McpScope[]) => void
  strings: McpStrings
  disabled?: boolean
}

/** Read/write toggles per Kairo domain, shared by consent + settings. */
export function ScopePicker({ scopes, onChange, strings, disabled }: ScopePickerProps) {
  return (
    <ul className="divide-y divide-border/60">
      {MCP_DOMAINS.map((domain) => (
        <li key={domain} className="flex items-center justify-between gap-3 py-2.5">
          <span className="text-sm text-text">{strings.domains[domain]}</span>
          <span className="flex shrink-0 gap-2">
            {(['read', 'write'] as const).map((action) => {
              const scope = `${domain}:${action}` as McpScope
              const active = scopes.includes(scope)
              return (
                <button
                  key={action}
                  type="button"
                  disabled={disabled}
                  aria-pressed={active}
                  aria-label={`${strings.domains[domain]} — ${action === 'read' ? strings.read : strings.write}`}
                  onClick={() => onChange(toggleScope(scopes, scope))}
                  className={clsx(
                    'rounded-full px-3 py-1 text-xs font-medium transition-colors disabled:opacity-50',
                    active
                      ? 'bg-accent text-bg'
                      : 'bg-surface-2 text-text-secondary border border-border/80',
                  )}
                >
                  {action === 'read' ? strings.read : strings.write}
                </button>
              )
            })}
          </span>
        </li>
      ))}
    </ul>
  )
}
