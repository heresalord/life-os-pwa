import { useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import { startOfWeek, endOfWeek, eachDayOfInterval, format, subDays } from 'date-fns'
import { Flame, Calendar, ChevronRight, TrendingUp, Trophy, Target, CalendarDays, Frown, Annoyed, Meh, Smile, Laugh } from 'lucide-react'
import { useTranslation, localizedWeekdayNames } from '../../i18n'
import { useDailyLogStreak } from '../../hooks/useDailyLogStreak'
import clsx from 'clsx'

const MOOD_ICONS = [Frown, Annoyed, Meh, Smile, Laugh]

export function DailyLogHistoryPage() {
  const { t, locale, formatDate, formatNumber } = useTranslation()
  const moodLabels = [t('daily.mood.low'), t('daily.mood.difficult'), t('daily.mood.okay'), t('daily.mood.good'), t('daily.mood.great')]
  const weekdayLabels = localizedWeekdayNames(locale, 'short')
  const navigate = useNavigate()
  const stats = useDailyLogStreak()
  const records = stats.records

  // Create mapping of date -> record
  const recordsMap = useMemo(() => {
    const map = new Map<string, typeof records[0]>()
    records.forEach(r => map.set(r.date, r))
    return map
  }, [records])

  // Heatmap: last 20 weeks
  const heatmapData = useMemo(() => {
    const numWeeks = 20
    const today = new Date()
    const start = startOfWeek(subDays(today, numWeeks * 7), { weekStartsOn: 1 })
    const end = endOfWeek(today, { weekStartsOn: 1 })
    const days = eachDayOfInterval({ start, end })

    // Group days by week (columns)
    const weeks: Date[][] = []
    for (let i = 0; i < days.length; i += 7) {
      weeks.push(days.slice(i, i + 7))
    }
    return weeks
  }, [])


  // Get color for daily score cell
  const getCellClass = (score: number | null | undefined, isFuture: boolean) => {
    if (isFuture) return 'bg-transparent border-transparent'
    if (score === undefined || score === null) return 'bg-surface-2 border-border/80'
    if (score >= 80) return 'bg-success/70 border-success text-success-foreground'
    if (score >= 50) return 'bg-warning/70 border-warning text-warning-foreground'
    if (score > 0) return 'bg-danger/60 border-danger text-danger-foreground'
    return 'bg-surface-2 border-border/80'
  }

  // Sorted list of past logs (descending)
  const sortedArchive = useMemo(() => {
    return [...records].sort((a, b) => b.date.localeCompare(a.date))
  }, [records])

  return (
    <div className="space-y-6 max-w-4xl mx-auto pb-12">
      {/* Header */}
      <header className="flex items-center justify-between">
        <div>
          <button
            onClick={() => navigate('/day')}
            className="text-xs text-accent font-semibold hover:underline mb-2 inline-flex items-center min-h-11"
          >
            {t('daily.history.back')}
          </button>
          <h1 className="text-2xl font-display font-semibold text-text flex items-center gap-2">
            <Calendar className="text-accent" />
            {t('daily.history.title')}
          </h1>
        </div>
      </header>

      {/* Hero Streak Card & Supporting Stats */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        {/* Visual Anchor: Current Streak Hero Card */}
        <div className="sm:col-span-3 bg-gradient-to-r from-warning/15 via-surface to-surface border border-warning/30 rounded-2xl p-6 flex flex-col sm:flex-row items-center justify-between gap-4 shadow-sm">
          <div className="flex items-center gap-4 text-center sm:text-left">
            <div className="w-14 h-14 rounded-2xl bg-warning/20 border border-warning/40 flex items-center justify-center text-warning flex-shrink-0 shadow-inner">
              <Flame size={32} className="fill-warning" />
            </div>
            <div>
              <div className="flex items-baseline gap-2 justify-center sm:justify-start">
                <span className="text-4xl font-display font-bold text-text tabular-nums tracking-tight">
                  {formatNumber(stats.currentStreak)}
                </span>
                <span className="text-sm font-semibold text-warning">
                  {(locale === 'fr' ? stats.currentStreak <= 1 : stats.currentStreak === 1) ? t('daily.history.streak_unit_one') : t('daily.history.streak_unit_other')}
                </span>
              </div>
              <p className="text-xs text-text-secondary mt-0.5">
                {stats.currentStreak >= 3
                  ? t('daily.history.streak_momentum')
                  : t('daily.history.streak_hint')}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-3 text-xs text-text-muted bg-surface-2/60 border border-border/60 px-3.5 py-2 rounded-xl">
            <Trophy size={15} className="text-accent flex-shrink-0" />
            <span>{t('daily.history.best_streak', { count: stats.maxStreak })}</span>
          </div>
        </div>

        {/* Secondary Metric Cards */}
        <div className="bg-surface border border-border rounded-2xl p-4 text-center flex flex-col items-center justify-center space-y-1">
          <div className="w-8 h-8 rounded-full bg-accent/10 flex items-center justify-center text-accent flex-shrink-0">
            <Trophy size={16} />
          </div>
          <p className="text-2xl font-display font-bold text-text tabular-nums mt-1">{formatNumber(stats.maxStreak)}</p>
          <p className="text-xs text-text-secondary font-medium">{t('daily.history.max_streak')}</p>
          <p className="text-xs text-text-muted">{t('daily.history.all_time_best')}</p>
        </div>
        <div className="bg-surface border border-border rounded-2xl p-4 text-center flex flex-col items-center justify-center space-y-1">
          <div className="w-8 h-8 rounded-full bg-success/10 flex items-center justify-center text-success flex-shrink-0">
            <Target size={16} />
          </div>
          <p className="text-2xl font-display font-bold text-text tabular-nums mt-1">{formatNumber(stats.averageScore)}</p>
          <p className="text-xs text-text-secondary font-medium">{t('daily.history.avg_day_score')}</p>
          <p className="text-xs text-text-muted">{t('daily.history.out_of_100')}</p>
        </div>
        <div className="bg-surface border border-border rounded-2xl p-4 text-center flex flex-col items-center justify-center space-y-1">
          <div className="w-8 h-8 rounded-full bg-info/10 flex items-center justify-center text-info flex-shrink-0">
            <CalendarDays size={16} />
          </div>
          <p className="text-2xl font-display font-bold text-text tabular-nums mt-1">{formatNumber(stats.totalDays)}</p>
          <p className="text-xs text-text-secondary font-medium">{t('daily.history.logged_days')}</p>
          <p className="text-xs text-text-muted">{t('daily.history.total_entries')}</p>
        </div>
      </div>

      {/* 20-Week Score Heatmap Card */}
      <div className="bg-surface border border-border rounded-2xl p-5 shadow-[var(--shadow-card)] space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
          <h3 className="text-xs font-bold text-text-secondary uppercase tracking-wider flex items-center gap-2">
            <Flame size={12} className="text-warning fill-warning" />
            {t('daily.history.heatmap_title')}
          </h3>
          <span className="text-xs text-text-muted font-medium">{t('daily.history.heatmap_hint')}</span>
        </div>

        <div className="overflow-x-auto pb-2 scrollbar-none flex justify-start">
          <div className="flex gap-2 flex-row">
            {/* Day Labels on left side */}
            <div className="flex flex-col gap-2 text-xs text-text-secondary pr-2 justify-between py-1 font-semibold" aria-hidden="true">
              <span>{weekdayLabels[0]}</span>
              <span>{weekdayLabels[2]}</span>
              <span>{weekdayLabels[4]}</span>
              <span>{weekdayLabels[6]}</span>
            </div>

            {/* Grid Columns (Weeks) */}
            <div className="flex gap-2">
              {heatmapData.map((week, wIdx) => (
                <div key={wIdx} className="flex flex-col gap-2">
                  {week.map((day, dIdx) => {
                    const dateStr = format(day, 'yyyy-MM-dd')
                    const rec = recordsMap.get(dateStr)
                    const score = rec?.day_score
                    const isFuture = day > new Date()

                    return (
                      <button
                        key={dIdx}
                        disabled={isFuture}
                        onClick={() => navigate(`/day/${dateStr}`)}
                        aria-label={score !== undefined && score !== null
                          ? t('daily.history.cell_score', { date: formatDate(dateStr + 'T12:00:00', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }), score: formatNumber(score) })
                          : t('daily.history.cell_no_log', { date: formatDate(dateStr + 'T12:00:00', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) })}
                        title={score !== undefined && score !== null
                          ? t('daily.history.cell_score', { date: formatDate(dateStr + 'T12:00:00'), score: formatNumber(score) })
                          : t('daily.history.cell_no_log', { date: formatDate(dateStr + 'T12:00:00') })}
                        className={clsx(
                          'w-3.5 h-3.5 rounded-[4px] border transition-all hover:scale-110',
                          getCellClass(score, isFuture)
                        )}
                      />
                    )
                  })}
                </div>
              ))}
            </div>
          </div>
        </div>

        <p className="sr-only">{t('daily.history.heatmap_summary', { count: stats.totalDays, average: formatNumber(stats.averageScore) })}</p>

        {/* Heatmap Legend */}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-text-muted justify-end pt-1 border-t border-border/30">
          <div className="flex items-center gap-1">
            <div className="w-3 h-3 rounded bg-success/70 border border-success" />
            <span>{t('daily.history.legend_good')}</span>
          </div>
          <div className="flex items-center gap-1">
            <div className="w-3 h-3 rounded bg-warning/70 border border-warning" />
            <span>{t('daily.history.legend_okay')}</span>
          </div>
          <div className="flex items-center gap-1">
            <div className="w-3 h-3 rounded bg-danger/60 border border-danger" />
            <span>{t('daily.history.legend_low')}</span>
          </div>
          <div className="flex items-center gap-1">
            <div className="w-3 h-3 rounded bg-surface-2 border border-border" />
            <span>{t('daily.history.legend_no_log')}</span>
          </div>
        </div>
      </div>

      {/* Archive Chronological Feed Card */}
      <div className="bg-surface border border-border rounded-2xl p-5 shadow-[var(--shadow-card)] space-y-4">
        <div className="pb-2 border-b border-border/50">
          <h3 className="text-sm font-semibold text-text flex items-center gap-2">
            <TrendingUp size={16} className="text-accent" />
            {t('daily.history.archive_title')}
          </h3>
        </div>

        {sortedArchive.length === 0 ? (
          <div className="text-center py-8 text-text-muted italic text-xs border border-dashed border-border rounded-xl">
            {t('daily.history.archive_empty')}
          </div>
        ) : (
          <div className="divide-y divide-border/40 max-h-[500px] overflow-y-auto pr-1">
            {sortedArchive.map(rec => (
              <div
                key={rec.id}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); navigate(`/day/${rec.date}`) } }}
                onClick={() => navigate(`/day/${rec.date}`)}
                className="flex items-center justify-between py-3 px-2 hover:bg-surface-2/60 rounded-xl transition-all cursor-pointer group"
              >
                <div className="space-y-2 min-w-0 pr-4">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-semibold text-text group-hover:text-accent transition-colors">
                      {formatDate(rec.date + 'T12:00:00', { weekday: 'long', month: 'short', day: 'numeric', year: 'numeric' })}
                    </span>
                    {rec.mood && (() => {
                      const MoodIcon = MOOD_ICONS[rec.mood - 1]
                      return (
                        <span title={moodLabels[rec.mood - 1]} role="img" aria-label={t('daily.history.mood_label', { label: moodLabels[rec.mood - 1] })}>
                          <MoodIcon size={14} className="text-text-muted" aria-hidden="true" />
                        </span>
                      )
                    })()}
                  </div>
                  
                  {/* Intention and Win snippets */}
                  <div className="space-y-0.5">
                    {rec.intent && (
                      <p className="text-xs text-text-secondary truncate">
                        <span className="font-semibold text-text-muted">{t('daily.history.intention_label')}</span> {rec.intent}
                      </p>
                    )}
                    {rec.win_of_day && (
                      <p className="text-xs text-text-secondary truncate">
                        <span className="font-semibold text-text-muted">{t('daily.history.win_label')}</span> {rec.win_of_day}
                      </p>
                    )}
                  </div>
                </div>

                {/* Score badge & Chevron */}
                <div className="flex items-center gap-3 flex-shrink-0">
                  <div className={clsx(
                    'text-xs font-bold px-3 py-1 rounded-full border tabular-nums',
                    (rec.day_score ?? 0) >= 80 ? 'bg-success/10 border-success/20 text-success'
                    : (rec.day_score ?? 0) >= 50 ? 'bg-warning/10 border-warning/20 text-warning'
                    : 'bg-danger/10 border-danger/20 text-danger'
                  )}>
                    {t('daily.history.score_badge', { score: formatNumber(rec.day_score ?? 0) })}
                  </div>
                  <ChevronRight size={16} className="text-text-muted group-hover:text-text transition-colors" />
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
