import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { Calendar, PenTool } from 'lucide-react'
import { useDailyRecord } from '../../../hooks/useDailyRecord'
import { useAppStore } from '../../../store/useAppStore'
import { haptic } from '../../../lib/haptic'
import clsx from 'clsx'
import { useTranslation } from '../../../i18n'

const MOODS = [
  { value: 1, emoji: '😢' },
  { value: 2, emoji: '😕' },
  { value: 3, emoji: '😐' },
  { value: 4, emoji: '🙂' },
  { value: 5, emoji: '😄' },
]

export function DailyLogQuickWidget() {
  const { t, formatNumber } = useTranslation()
  const moodLabels = [t('daily.mood.awful'), t('daily.mood.bad'), t('daily.mood.okay'), t('daily.mood.good'), t('daily.mood.great')]
  const navigate = useNavigate()
  const { selectedDate } = useAppStore()
  const { data: record, isLoading, upsert } = useDailyRecord(selectedDate)

  const [intentInput, setIntentInput] = useState('')

  // Sync local input with DB record
  useEffect(() => {
    if (record) {
      setIntentInput(record.intent ?? '')
    } else {
      setIntentInput('')
    }
  }, [record])

  const handleMoodSelect = (moodVal: number) => {
    haptic('medium')
    upsert.mutate({ mood: moodVal })
  }

  const handleIntentBlur = () => {
    if (record?.intent !== intentInput) {
      upsert.mutate({ intent: intentInput })
    }
  }

  const handleIntentKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.currentTarget.blur()
    }
  }

  return (
    <div
      onClick={() => navigate('/day')}
      className="bg-surface border border-border rounded-[20px] p-4 flex flex-col justify-between h-full cursor-pointer hover:border-accent/40 hover:shadow-sm transition-all group"
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 mb-3 flex-shrink-0">
        <div className="flex items-center gap-2">
          <Calendar size={15} className="text-accent group-hover:scale-110 transition-transform" />
          <span className="font-semibold text-text uppercase tracking-wider text-xs">{t('daily.log.quick_entry')}</span>
        </div>
        {record?.day_score != null && (
          <span className="text-xs bg-accent/15 text-accent font-semibold px-2 py-0.5 rounded-full">
            {t('daily.log.score', { score: formatNumber(record.day_score) })}
          </span>
        )}
      </div>

      {/* Content */}
      <div className="flex-1 flex flex-col justify-between gap-2.5">
        {isLoading ? (
          <div className="flex items-center justify-center py-4">
            <div className="w-5 h-5 border-2 border-accent/20 border-t-accent rounded-full animate-spin" />
          </div>
        ) : (
          <>
            {/* Mood Picker */}
            <div className="space-y-2">
              <span id="daily-quick-mood-label" className="block text-xs text-text-muted uppercase tracking-wider font-semibold pl-0.5">
                {t('daily.mood.how')}
              </span>
              <div className="grid grid-cols-5 gap-1.5" role="radiogroup" aria-labelledby="daily-quick-mood-label">
                {MOODS.map(m => {
                  const isSelected = record?.mood === m.value
                  return (
                    <button
                      key={m.value}
                      type="button"
                      role="radio"
                      aria-checked={isSelected}
                      aria-label={t('daily.mood.label', { label: moodLabels[m.value - 1] })}
                      onClick={(e) => {
                        e.stopPropagation() // Prevent card click navigation
                        handleMoodSelect(m.value)
                      }}
                      className={clsx(
                        "flex flex-col items-center justify-center h-12 rounded-xl border text-[22px] transition-all duration-200 hover:scale-[1.03] active:scale-95",
                        isSelected
                          ? "bg-accent/10 border-accent/60 shadow-inner scale-105"
                          : "bg-surface-2 border-border/80 text-text-muted hover:border-text-secondary"
                      )}
                      title={moodLabels[m.value - 1]}
                    >
                      <span aria-hidden="true">{m.emoji}</span><span className="sr-only">{moodLabels[m.value - 1]}</span>
                    </button>
                  )
                })}
              </div>
            </div>

            {/* Daily Intent */}
            <div className="space-y-2" onClick={(e) => e.stopPropagation()}>
              <label htmlFor="daily-quick-intent" className="block text-xs text-text-muted uppercase tracking-wider font-semibold pl-0.5 flex items-center gap-1">
                <PenTool size={10} /> {t('daily.log.todays_intent')}
              </label>
              <input
                id="daily-quick-intent"
                type="text"
                value={intentInput}
                onChange={e => setIntentInput(e.target.value)}
                onBlur={handleIntentBlur}
                onKeyDown={handleIntentKeyDown}
                placeholder={t('daily.log.intent_placeholder')}
                className="w-full bg-surface-2 border border-border/70 rounded-xl px-3 py-2 text-xs text-text placeholder-text-muted focus:border-accent transition-colors"
              />
            </div>
          </>
        )}
      </div>
    </div>
  )
}
