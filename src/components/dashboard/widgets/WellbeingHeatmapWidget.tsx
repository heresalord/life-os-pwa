import { useNavigate } from 'react-router-dom'
import { Heart } from 'lucide-react'
import { useDailyRecordsRange } from '../../../hooks/useRangeQueries'
import { subDays, format, eachDayOfInterval } from 'date-fns'
import clsx from 'clsx'
import { useTranslation } from '../../../i18n'

export function WellbeingHeatmapWidget() {
  const { t, formatDate } = useTranslation()
  const moodLabels = [t('daily.mood.awful'), t('daily.mood.bad'), t('daily.mood.okay'), t('daily.mood.good'), t('daily.mood.great')]
  const moodEmoji = ['😢', '😕', '😐', '🙂', '😄']
  const navigate = useNavigate()

  const endDate   = new Date()
  const startDate = subDays(endDate, 29)
  const fromStr   = format(startDate, 'yyyy-MM-dd')
  const toStr     = format(endDate, 'yyyy-MM-dd')

  const { data: records = [], isLoading } = useDailyRecordsRange(fromStr, toStr)

  const days = eachDayOfInterval({ start: startDate, end: endDate })

  const getMoodColor = (mood: number | null | undefined) => {
    if (mood === undefined || mood === null) return 'bg-surface-2 border-border/40 hover:border-text-muted/40'
    if (mood === 1) return 'bg-danger border-danger/20 hover:scale-110'
    if (mood === 2) return 'bg-danger/50 border-danger/10 hover:scale-110'
    if (mood === 3) return 'bg-warning border-warning/20 hover:scale-110'
    if (mood === 4) return 'bg-success/50 border-success/10 hover:scale-110'
    return 'bg-success border-success/20 hover:scale-110'
  }

  const getMoodLabel = (mood: number | null | undefined) =>
    mood && mood >= 1 && mood <= 5
      ? `${moodLabels[mood - 1]} ${moodEmoji[mood - 1]}`
      : t('daily.mood.not_logged')
  const loggedCount = days.filter(d => records.some(r => r.date === format(d, 'yyyy-MM-dd') && r.mood != null)).length
  const summary = t('daily.wellbeing.summary', { count: loggedCount })

  return (
    <div
      onClick={() => navigate('/day/history')}
      className="bg-surface border border-border rounded-[20px] p-4 flex flex-col justify-between h-full cursor-pointer hover:border-accent/40 hover:shadow-sm transition-all group"
    >
      {/* Header */}
      <div className="flex items-center justify-between mb-2 flex-shrink-0">
        <div className="flex items-center gap-2">
          <Heart size={15} className="text-accent group-hover:scale-110 transition-transform" />
          <span className="font-semibold text-text uppercase tracking-wider text-xs">{t('daily.wellbeing.heatmap')}</span>
        </div>
        <span className="text-xs text-text-muted font-medium">{t('daily.wellbeing.thirty_day_mood')}</span>
      </div>

      {/* Grid */}
      <div className="flex-1 flex flex-col justify-center">
        {isLoading ? (
          <div className="flex items-center justify-center py-4">
            <div className="w-5 h-5 border-2 border-accent/20 border-t-accent rounded-full animate-spin" />
          </div>
        ) : (
          <div className="space-y-3">
            <div className="grid grid-cols-10 gap-2 justify-center max-w-sm mx-auto" role="img" aria-label={summary}>
              {days.map(d => {
                const dateStr = format(d, 'yyyy-MM-dd')
                const rec     = records.find(r => r.date === dateStr)
                const mood    = rec?.mood

                return (
                  <div
                    key={dateStr}
                    className={clsx(
                      'aspect-square rounded-md border transition-all duration-200 cursor-pointer',
                      getMoodColor(mood)
                    )}
                    aria-hidden="true"
                    title={t('daily.wellbeing.cell_label', { date: formatDate(d, { day: 'numeric', month: 'short' }), mood: getMoodLabel(mood) })}
                  />
                )
              })}
            </div>

            {/* Legend */}
            <p className="sr-only">{summary}</p>
            <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-xs text-text-muted font-semibold uppercase tracking-wider">
              <span className="flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded bg-danger" /> {t('daily.mood.awful')}
              </span>
              <span className="flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded bg-warning" /> {t('daily.mood.okay')}
              </span>
              <span className="flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded bg-success" /> {t('daily.mood.great')}
              </span>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
