
import { useNotesQuery } from '../../hooks/useNotesQuery'
import { useInboxQuery } from '../../hooks/useInboxQuery'
import { useAppStore } from '../../store/useAppStore'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from '../../i18n'

export function NotesInboxPanel() {
  const { t } = useTranslation()
  const { selectedDate } = useAppStore()
  const { data: notes = [] } = useNotesQuery(selectedDate)
  const { data: pending = [] } = useInboxQuery(false)
  const navigate = useNavigate()
  const templateLabels: Record<string, string> = {
    free: t('daily.notes.template_free'),
    quick: t('daily.notes.template_quick'),
    morning: t('daily.notes.template_morning'),
    evening: t('daily.notes.template_evening'),
    'weekly-review': t('daily.notes.template_weekly_review'),
    gratitude: t('daily.notes.template_gratitude'),
    'book-notes': t('daily.notes.template_book_notes'),
    'meeting-notes': t('daily.notes.template_meeting_notes'),
  }

  return (
    <div className="bg-surface border border-border rounded-2xl p-4 space-y-3">
      <div className="flex items-center justify-between">
        <span className="text-xs text-text-muted">{t('daily.notes.today_count', { count: notes.length })}</span>
        {pending.length > 0 && (
          <button onClick={() => navigate('/inbox')} className="text-xs bg-warning/20 text-warning px-3 min-h-11 inline-flex items-center rounded-full">
            {t('daily.notes.in_inbox', { count: pending.length })}
          </button>
        )}
      </div>
      {notes.slice(0, 3).map(n => (
        <div key={n.id} className="flex items-center gap-2">
          <span className="text-xs text-text-muted w-16 flex-shrink-0 capitalize break-words">{templateLabels[n.template ?? 'free'] ?? n.template}</span>
          <span className="text-sm text-text truncate">{n.title}</span>
        </div>
      ))}
      {notes.length === 0 && (
        <p className="text-xs text-text-muted">{t('daily.notes.none_yet_hint')}</p>
      )}
    </div>
  )
}
