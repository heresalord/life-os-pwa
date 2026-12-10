import React from 'react'
import { translate } from '../i18n'
import { useAppStore } from '../store/useAppStore'

interface State { hasError: boolean; error: Error | null }

interface Props {
  children: React.ReactNode
  /** Optional custom fallback. Defaults to a full-screen error card. */
  fallback?: React.ReactNode
  /** If true, shows a minimal inline error instead of full-screen. */
  inline?: boolean
}

/**
 * Catches any render/lifecycle error below this boundary and shows a
 * recoverable fallback instead of a blank screen.
 *
 * Usage:
 *   <ErrorBoundary>…</ErrorBoundary>
 *   <ErrorBoundary inline fallback={<span>…</span>}>…</ErrorBoundary>
 */
export class ErrorBoundary extends React.Component<Props, State> {
  constructor(props: Props) {
    super(props)
    this.state = { hasError: false, error: null }
  }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error }
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('[Kairo] Uncaught render error:', error.message, info.componentStack)
  }

  render() {
    if (!this.state.hasError) return this.props.children

    if (this.props.fallback) return this.props.fallback

    const locale = useAppStore.getState().locale
    const t = (key: string) => translate(locale, key)
    if (this.props.inline) {
      return (
        <div className="flex items-center justify-center p-4 text-xs text-text-muted" role="alert">
          {t('shell.error_boundary.component_unavailable')}
        </div>
      )
    }

    return (
      <div className="min-h-screen bg-bg flex flex-col items-center justify-center gap-4 p-6 text-center" role="alert">
        <div className="text-3xl font-display text-accent">Kairo</div>
        <div className="space-y-2">
          <p className="text-sm font-semibold text-text">{t('shell.error_boundary.title')}</p>
          <p className="text-xs text-text-muted max-w-xs leading-relaxed font-mono bg-surface-2 px-3 py-2 rounded-lg border border-border">
            {t('shell.error_boundary.description')}
          </p>
        </div>
        <button
          onClick={() => window.location.reload()}
          className="px-5 py-2 min-h-[44px] bg-accent text-bg text-sm font-semibold rounded-xl hover:bg-accent/90 transition-colors"
        >
          {t('shell.error_boundary.reload')}
        </button>
      </div>
    )
  }
}
