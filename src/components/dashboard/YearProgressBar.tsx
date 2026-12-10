import { getWeek, getDayOfYear } from 'date-fns'
import { useTranslation } from '../../i18n'

export function YearProgressBar() {
  const { t, locale, formatNumber, formatPercent } = useTranslation()
  const now   = new Date()
  const year  = now.getFullYear()
  const start = new Date(year, 0, 1)
  const end   = new Date(year + 1, 0, 1)
  const pct   = Math.round(((now.getTime() - start.getTime()) / (end.getTime() - start.getTime())) * 100)
  const day   = getDayOfYear(now)
  const week  = getWeek(now, { weekStartsOn: locale === 'fr' ? 1 : 0 })
  const daysLeft = Math.ceil((end.getTime() - now.getTime()) / (1000 * 60 * 60 * 24))

  return (
    <div className="mb-2">
      <div className="flex flex-wrap justify-between gap-x-3 gap-y-1 text-xs text-text-muted mb-2">
        <div className="flex items-center gap-3">
          <span className="font-medium text-text">{formatNumber(year, { useGrouping: false })}</span>
          <span>{t('daily.year.day', { day: formatNumber(day) })}</span>
          <span>{t('daily.year.week', { week: formatNumber(week) })}</span>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-text-muted">{t('daily.year.days_left', { count: daysLeft })}</span>
          <span className="font-medium text-text">{formatPercent(pct / 100)}</span>
        </div>
      </div>
      <div className="h-1.5 bg-surface-2 rounded-full overflow-hidden" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={t('daily.year.progress_title', { year: formatNumber(year, { useGrouping: false }) })}>
        <div
          className="h-full bg-accent/60 rounded-full transition-all duration-700"
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  )
}
