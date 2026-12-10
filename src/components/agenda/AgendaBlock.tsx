import { useRef, useState } from 'react'
import { Trash2, GripVertical, Repeat, Pencil } from 'lucide-react'
import type { AgendaBlock as AgendaBlockType } from '../../types/models'
import type { DraggableProvidedDragHandleProps } from '@hello-pangea/dnd'
import { useNowMinutes } from '../../hooks/useNowMinutes'
import { EditBlockModal } from './AddBlockModal'
import clsx from 'clsx'
import { useTranslation } from '../../i18n'

interface AgendaBlockProps {
  block: AgendaBlockType
  onDelete: (id: string) => void
  onEdit?: (block: AgendaBlockType) => void
  dragHandleProps?: DraggableProvidedDragHandleProps | null
}


function toMins(t: string) {
  const [h, m] = t.split(':').map(Number)
  return h * 60 + m
}

export function AgendaBlock({ block, onDelete, onEdit, dragHandleProps }: AgendaBlockProps) {
  const { t, formatTime: formatClock } = useTranslation()
  const [swiped, setSwiped] = useState(false)
  const [editOpen, setEditOpen] = useState(false)
  const touchStartX = useRef<number | null>(null)
  const nowMins = useNowMinutes()

  const isAllDay  = block.all_day
  const startMins = toMins(block.start_time)
  const endMins   = toMins(block.end_time)
  const isActive  = !isAllDay && nowMins >= startMins && nowMins < endMins
  const pct       = isActive
    ? Math.round(((nowMins - startMins) / (endMins - startMins)) * 100)
    : 0

  const handleTouchStart = (e: React.TouchEvent) => { touchStartX.current = e.touches[0].clientX }
  const handleTouchMove  = (e: React.TouchEvent) => {
    if (!touchStartX.current) return
    const diff = touchStartX.current - e.touches[0].clientX
    if (diff > 50)  setSwiped(true)
    if (diff < -50) setSwiped(false)
  }
  const handleTouchEnd = () => { touchStartX.current = null }

  const formatTime = (hhmm: string) => {
    const [h, m] = hhmm.split(':').map(Number)
    return formatClock(new Date(2000, 0, 1, h, m))
  }

  const getDuration = () => {
    const mins = endMins - startMins
    if (mins < 60) return t('core.agenda.duration_minutes', { count: mins })
    const h = Math.floor(mins / 60), m = mins % 60
    return m > 0 ? t('core.agenda.duration_hours_minutes', { hours: h, minutes: m }) : t('core.agenda.duration_hours', { hours: h })
  }

  const handleBlockClick = () => {
    if (swiped) {
      setSwiped(false)
      return
    }
    if (onEdit) {
      onEdit(block)
    } else {
      setEditOpen(true)
    }
  }

  return (
    <>
      <div className={clsx(
        'relative overflow-hidden rounded-xl border group cursor-pointer transition-all hover:border-accent/40',
        isActive ? 'border-accent/50 shadow-md shadow-accent/10' : 'border-border'
      )}>
        {/* Swipe delete background */}
        <div className="absolute inset-y-0 right-0 flex items-center justify-end bg-danger/20 px-4 w-full">
          <button type="button" aria-label={t('core.agenda.delete_block_named', { name: block.description })} onClick={() => onDelete(block.id)}
            className="p-2 min-h-11 min-w-11 flex items-center justify-center text-danger hover:bg-danger/10 rounded-full transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-accent">
            <Trash2 size={18} />
          </button>
        </div>

        <div
          onClick={handleBlockClick}
          onTouchStart={handleTouchStart}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEnd}
          className={clsx(
            'relative flex items-center p-3 bg-surface transition-transform duration-200 ease-out gap-2',
            isActive ? 'border-l-4 border-l-accent' : 'border-l-4 border-l-transparent',
            swiped ? '-translate-x-16' : 'translate-x-0'
          )}
        >
          {/* Drag handle */}
          {dragHandleProps && (
            <div
              {...dragHandleProps}
              onClick={(e) => e.stopPropagation()}
              className="text-text-muted hover:text-text-secondary transition-colors flex-shrink-0 cursor-grab active:cursor-grabbing touch-none select-none"
            >
              <GripVertical size={16} />
            </div>
          )}

          {/* Time column or All Day badge */}
          {isAllDay ? (
            <div className="w-24 flex-shrink-0 flex items-center pr-2 border-r border-border/50 mr-1">
              <span className="text-xs font-bold text-accent bg-accent/10 border border-accent/15 px-2 py-0.5 rounded-lg flex-shrink-0 uppercase tracking-wider">
                {t('core.agenda.all_day')}
              </span>
            </div>
          ) : (
            <div className="w-24 flex-shrink-0 flex flex-col items-start pr-2 border-r border-border/50 mr-1">
              <span className={clsx('text-sm font-semibold', isActive ? 'text-accent' : 'text-text')}>
                {formatTime(block.start_time)}
              </span>
              <span className="text-xs text-text-muted">{formatTime(block.end_time)}</span>
            </div>
          )}

          {/* Description + duration + now badge + recurrence */}
          <div className="flex flex-col min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <span className={clsx('text-sm font-medium truncate', isActive ? 'text-accent' : 'text-text')}>
                {block.description}
              </span>
              {isActive && (
                <span className="text-xs font-medium px-2 py-0.5 rounded-full bg-accent/20 text-accent flex-shrink-0 animate-pulse">
                  {t('core.agenda.now')}
                </span>
              )}
              {block.recurrence && (
                <span className="text-text-muted/70 flex items-center gap-1 text-xs" title={t('core.agenda.repeats_label', { kind: t(`core.agenda.repeat_kind_${(block.recurrence as any).type}`) })}>
                  <Repeat size={11} className="stroke-[2.5]" />
                </span>
              )}
            </div>
            <span className="text-xs text-text-muted mt-0.5">
              {isAllDay ? t('core.agenda.all_day_event') : getDuration()}
            </span>
          </div>

          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); onDelete(block.id) }}
            className="w-11 h-11 rounded-lg text-text-muted hover:text-danger hover:bg-danger/10 flex items-center justify-center opacity-70 md:opacity-0 md:group-hover:opacity-100 focus-visible:opacity-100 shrink-0 focus-visible:outline-2 focus-visible:outline-accent"
            aria-label={t('core.agenda.delete_block_named', { name: block.description })}
            title={t('common.delete')}
          >
            <Trash2 size={13} />
          </button>
          {/* Quick Edit icon */}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation()
              handleBlockClick()
            }}
            className="w-11 h-11 rounded-lg text-text-muted hover:text-text hover:bg-surface-2 flex items-center justify-center opacity-70 md:opacity-0 md:group-hover:opacity-100 focus-visible:opacity-100 sm:transition-opacity shrink-0 focus-visible:outline-2 focus-visible:outline-accent"
            aria-label={t('core.agenda.edit_block_named', { name: block.description })}
            title={t('core.agenda.edit_block')}
          >
            <Pencil size={13} />
          </button>
        </div>

        {/* Progress bar for active block */}
        {isActive && (
          <div className="absolute bottom-0 left-0 right-0 h-0.5 bg-accent/20">
            <div
              className="h-full bg-accent transition-all duration-60000"
              style={{ width: `${pct}%` }}
            />
          </div>
        )}
      </div>

      {/* Edit Modal */}
      <EditBlockModal
        date={block.date}
        block={block}
        open={editOpen}
        onOpenChange={setEditOpen}
      />
    </>
  )
}
