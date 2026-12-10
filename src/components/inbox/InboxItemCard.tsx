import React, { useRef, useState } from 'react'
import { Trash2, Share2, CalendarPlus } from 'lucide-react'
import { ProcessItemModal } from './ProcessItemModal'
import type { InboxItem } from '../../types/models'
import { ShareModal } from '../dashboard/ShareModal'
import { haptic } from '../../lib/haptic'
import { useInboxMutations } from '../../hooks/useInboxMutations'
import { useAppStore } from '../../store/useAppStore'
import clsx from 'clsx'
import { useTranslation } from '../../i18n'

export function InboxItemCard({ item, onDelete }: { item: InboxItem, onDelete: (id: string) => void }) {
  const { t, formatRelativeTime } = useTranslation()
  const [dragX, setDragX] = useState(0)
  const [swipedLeft, setSwipedLeft] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [shareOpen, setShareOpen] = useState(false)
  const touchStartX = useRef<number | null>(null)
  
  const { processItem } = useInboxMutations()
  const { selectedDate } = useAppStore()

  const handleTouchStart = (e: React.TouchEvent) => {
    touchStartX.current = e.touches[0].clientX
    setDragging(true)
  }

  const handleTouchMove = (e: React.TouchEvent) => {
    if (!touchStartX.current) return
    const diff = e.touches[0].clientX - touchStartX.current
    // Allow dragging but resist after thresholds
    if (diff > 120) {
      setDragX(120 + (diff - 120) * 0.2)
    } else if (diff < -120) {
      setDragX(-120 + (diff + 120) * 0.2)
    } else {
      setDragX(diff)
    }
  }

  const handleTouchEnd = () => {
    setDragging(false)
    touchStartX.current = null

    if (dragX < -60) {
      setSwipedLeft(true)
      setDragX(-64)
    } else if (dragX > 80) {
      haptic('success')
      processItem.mutate({
        id: item.id,
        updates: { processed: true, processed_at: new Date().toISOString(), processed_to: 'task' },
        target: { type: 'task', title: item.text.trim(), priority: null, date: selectedDate }
      })
      setDragX(0)
    } else {
      setSwipedLeft(false)
      setDragX(0)
    }
  }

  return (
    <div className="relative overflow-hidden rounded-xl bg-surface border border-border group animate-in fade-in duration-200">
      {/* Background slide right action: Convert to Task */}
      <div className="absolute inset-y-0 left-0 flex items-center justify-start bg-success/15 px-4 w-full">
        <div className="flex items-center gap-2 text-success font-semibold text-xs">
          <CalendarPlus size={16} />
          <span>{t('core.inbox.convert_to_task')}</span>
        </div>
      </div>

      {/* Background slide left action: Delete */}
      <div className="absolute inset-y-0 right-0 flex items-center justify-end bg-danger/20 px-4 w-full">
        <button type="button" aria-label={t('core.inbox.delete_named', { name: item.text })} onClick={() => { haptic('medium'); onDelete(item.id) }} className="p-2 min-h-11 min-w-11 flex items-center justify-center text-danger hover:bg-danger/10 rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-accent">
          <Trash2 size={18} />
        </button>
      </div>

      <ProcessItemModal item={item}>
        <button
          onTouchStart={handleTouchStart}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEnd}
          style={{
            transform: `translateX(${dragging ? dragX : (swipedLeft ? -64 : 0)}px)`
          }}
          className={clsx(
            "w-full relative flex flex-col p-4 bg-surface text-left hover:bg-surface-2",
            !dragging && "transition-transform duration-200 ease-out"
          )}
        >
          <div className="flex items-center justify-between mb-2 w-full">
            <span className="text-xs font-medium uppercase tracking-wider px-2 py-0.5 rounded bg-surface-2 text-text-muted border border-border">
              {t(`core.inbox.type_${item.type}`)}
            </span>
            <div className="flex items-center gap-2">
              <span className="text-xs text-text-muted">
                {formatRelativeTime(item.captured_at)}
              </span>
              <span
                role="button"
                tabIndex={0}
                aria-label={t('core.inbox.share_item')}
                onClick={(e) => {
                  e.stopPropagation()
                  setShareOpen(true)
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    e.stopPropagation()
                    setShareOpen(true)
                  }
                }}
                className="p-2 min-h-11 min-w-11 flex items-center justify-center rounded text-text-muted hover:text-accent hover:bg-surface-3 transition-colors opacity-70 md:opacity-0 md:group-hover:opacity-100 focus-visible:opacity-100 cursor-pointer focus-visible:outline-2 focus-visible:outline-accent"
                title={t('core.inbox.share_item')}
              >
                <Share2 size={12} />
              </span>
            </div>
          </div>
          <p className="text-sm text-text leading-relaxed line-clamp-3">{item.text}</p>
          <span className="mt-2 flex justify-end">
            <span
              role="button"
              tabIndex={0}
              aria-label={t('core.inbox.delete_named', { name: item.text })}
              title={t('common.delete')}
              onClick={(e) => { e.stopPropagation(); haptic('medium'); onDelete(item.id) }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault()
                  e.stopPropagation()
                  haptic('medium')
                  onDelete(item.id)
                }
              }}
              className="p-2 min-h-11 min-w-11 flex items-center justify-center rounded text-text-muted hover:text-danger hover:bg-danger/10 transition-colors opacity-70 md:opacity-0 md:group-hover:opacity-100 focus-visible:opacity-100 cursor-pointer focus-visible:outline-2 focus-visible:outline-accent"
            >
              <Trash2 size={13} />
            </span>
          </span>
        </button>
      </ProcessItemModal>

      <ShareModal
        isOpen={shareOpen}
        onClose={() => setShareOpen(false)}
        itemType="inbox"
        itemId={item.id}
        itemName={item.text || t('core.inbox.item_fallback')}
      />
    </div>
  )
}
