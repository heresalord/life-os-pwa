import React, { useState, useMemo } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useInboxQuery } from '../../hooks/useInboxQuery'
import { useInboxMutations } from '../../hooks/useInboxMutations'
import { useScrollToHighlight } from '../../hooks/useScrollToHighlight'
import { useAuth } from '../../hooks/useAuth'
import { useDraft } from '../../hooks/useDraft'
import { InboxItemCard } from '../../components/inbox/InboxItemCard'
import { EmptyState } from '../../components/EmptyState'
import { InboxListSkeleton } from '../../components/Skeleton'
import { haptic } from '../../lib/haptic'
import { Inbox, Plus, FileText, Lightbulb, AlertTriangle, CheckSquare, Layers } from 'lucide-react'
import clsx from 'clsx'
import { useTranslation } from '../../i18n'

type FilterType = 'all' | 'thought' | 'idea' | 'worry' | 'todo' | 'other'

const CHIPS: { value: FilterType; labelKey: string; icon: React.ComponentType<any> }[] = [
  { value: 'all',     labelKey: 'core.inbox.filter_all',      icon: Layers },
  { value: 'thought', labelKey: 'core.inbox.filter_thoughts', icon: FileText },
  { value: 'idea',    labelKey: 'core.inbox.filter_ideas',    icon: Lightbulb },
  { value: 'worry',   labelKey: 'core.inbox.filter_worries',  icon: AlertTriangle },
  { value: 'todo',    labelKey: 'core.inbox.filter_todos',    icon: CheckSquare },
]

export function InboxPage() {
  const { t } = useTranslation()
  const { data: items = [], isLoading } = useInboxQuery(false)
  const { deleteItem, addItem } = useInboxMutations()
  const [searchParams] = useSearchParams()
  const highlight = searchParams.get('highlight')
  const { user } = useAuth()

  // A2: persist the capture box text across force-quit / WebView reclaim
  const draftKey = user ? `draft:${user.id}:inbox-capture` : 'draft:anon:inbox-capture'
  const [captureText, setCaptureText, clearCaptureDraft] = useDraft(draftKey, '')

  // Filter state — intentionally NOT persisted (trivial to re-set, no data loss)
  const [activeFilter, setActiveFilter] = useState<FilterType>('all')

  useScrollToHighlight(highlight, !isLoading)

  const handleCaptureSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!captureText.trim()) return
    haptic('success')
    addItem.mutate(captureText.trim())
    setCaptureText('')
    clearCaptureDraft()
  }

  const filteredItems = useMemo(() => {
    if (activeFilter === 'all') return items
    return items.filter(item => item.type === activeFilter)
  }, [items, activeFilter])

  return (
    <div className="space-y-5 lg:max-w-4xl">
      <header className="flex items-end justify-between">
        <div>
          <h1 className="text-2xl font-display text-text">
            {items.length > 0 ? t('core.inbox.to_process', { count: items.length }) : t('core.inbox.title')}
          </h1>
          <p className="text-xs text-text-muted mt-0.5">{t('core.inbox.subtitle')}</p>
        </div>
      </header>

      {/* Quick capture — styled as integrated bar */}
      <form onSubmit={handleCaptureSubmit} className="flex items-center gap-2 bg-surface border border-border rounded-2xl px-4 py-3 focus-within:border-accent transition-colors">
        <Plus size={18} className="text-text-muted flex-shrink-0" />
        <input
          type="text"
          placeholder={t('core.inbox.capture_placeholder')}
          value={captureText}
          onChange={e => setCaptureText(e.target.value)}
          className="flex-1 bg-transparent text-sm text-text placeholder-text-muted outline-none"
        />
        {captureText && (
          <button
            type="submit"
            disabled={!captureText.trim() || addItem.isPending}
            aria-label={t('common.add')}
            className="text-accent text-xs font-semibold disabled:opacity-50 min-h-11 px-2 focus-visible:outline-2 focus-visible:outline-accent rounded-lg"
          >
            {t('common.add')}
          </button>
        )}
      </form>

      {/* Filter Chips */}
      {items.length > 0 && (
        <div className="flex gap-2 overflow-x-auto pb-1 scrollbar-none snap-x -mx-4 px-4 sm:mx-0 sm:px-0">
          {CHIPS.map(c => {
            const Icon = c.icon
            const isActive = activeFilter === c.value
            return (
              <button
                key={c.value}
                type="button"
                aria-pressed={isActive}
                onClick={() => { haptic('light'); setActiveFilter(c.value) }}
                className={clsx(
                  'flex items-center gap-2 px-3 py-2 rounded-full text-xs font-semibold border transition-all flex-shrink-0 snap-start',
                  isActive
                    ? 'border-accent text-accent bg-accent/10 shadow-sm'
                    : 'border-border text-text-muted bg-surface hover:text-text hover:border-text-secondary'
                )}
              >
                <Icon size={12} />
                <span>{t(c.labelKey)}</span>
              </button>
            )
          })}
        </div>
      )}

      {isLoading ? (
        <InboxListSkeleton count={6} />
      ) : filteredItems.length === 0 && activeFilter === 'all' && items.length === 0 ? (
        // Inbox Zero state
        <div className="flex flex-col items-center justify-center py-16 text-center">
          <div aria-hidden="true" className="text-5xl mb-4">🎉</div>
          <h2 className="font-display text-2xl font-bold text-text mb-2">{t('core.inbox.zero_title')}</h2>
          <p className="text-text-muted text-sm max-w-xs">
            {t('core.inbox.zero_hint')}
          </p>
        </div>
      ) : filteredItems.length === 0 ? (
        <EmptyState
          icon={<Inbox size={40} />}
          title={activeFilter === 'all' ? t('core.inbox.clear_title') : t('core.inbox.no_filter_match')}
          message={activeFilter === 'all' ? t('core.inbox.clear_hint') : t('core.inbox.filter_hint')}
        />
      ) : (
        // ── Desktop: 2-column card grid; mobile: single column ──
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          {filteredItems.map(item => (
            <div key={item.id} data-item-id={item.id} className="rounded-2xl">
              <InboxItemCard
                item={item as any}
                onDelete={(id) => deleteItem.mutate(id)}
              />
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
