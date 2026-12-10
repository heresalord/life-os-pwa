import { useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import { Sun, Moon, Flame, Calendar, CheckCircle2 } from 'lucide-react'
import { useAppStore } from '../../store/useAppStore'
import { useDailyLogStreak } from '../../hooks/useDailyLogStreak'
import { useTranslation } from '../../i18n'

export function DailyLogWidget() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { selectedDate } = useAppStore()
  const { currentStreak: streak, records } = useDailyLogStreak()

  // Find record for the selected date
  const selectedRecord = useMemo(() => {
    return records.find(r => r.date === selectedDate)
  }, [records, selectedDate])

  const morningComplete = selectedRecord?.morning_complete ?? false
  const eveningComplete = selectedRecord?.evening_complete ?? false

  return (
    <div className="bg-surface border border-border rounded-2xl p-4.5 space-y-4 shadow-[var(--shadow-card)] relative overflow-hidden">
      {/* Top Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Calendar size={16} className="text-accent" />
          <h3 className="text-sm font-semibold text-text">{t('daily.log.title')}</h3>
        </div>
        
        {/* Streak Badge */}
        <div className="flex items-center gap-1 bg-warning/10 border border-warning/20 text-warning px-3 py-0.5 rounded-full text-xs font-bold uppercase tracking-wider">
          <Flame size={12} className="fill-warning" />
          <span>{t('daily.streak.days_badge', { count: streak })}</span>
        </div>
      </div>

      {/* Routine Cards Grid */}
      <div className="grid grid-cols-2 gap-3">
        {/* Morning Button */}
        <button
          onClick={() => navigate(`/day?guided=morning`)}
          className={`flex flex-col items-center justify-center p-4 rounded-xl border text-center transition-all ${
            morningComplete
              ? 'bg-warning/5 border-warning/20 text-warning'
              : 'bg-surface-2 border-border hover:border-warning/40 text-text-secondary hover:text-text'
          }`}
        >
          {morningComplete ? (
            <CheckCircle2 size={24} className="text-warning mb-2" />
          ) : (
            <Sun size={24} className="text-warning mb-2" />
          )}
          <span className="text-xs font-semibold">{t('daily.log.morning_ritual')}</span>
          <span className="text-xs text-text-muted mt-1 font-medium">
            {morningComplete ? t('daily.log.completed') : t('daily.log.start_ritual')}
          </span>
        </button>

        {/* Evening Button */}
        <button
          onClick={() => navigate(`/day?guided=evening`)}
          className={`flex flex-col items-center justify-center p-4 rounded-xl border text-center transition-all ${
            eveningComplete
              ? 'bg-info/5 border-info/20 text-info'
              : 'bg-surface-2 border-border hover:border-info/40 text-text-secondary hover:text-text'
          }`}
        >
          {eveningComplete ? (
            <CheckCircle2 size={24} className="text-info mb-2" />
          ) : (
            <Moon size={24} className="text-info mb-2" />
          )}
          <span className="text-xs font-semibold">{t('daily.log.evening_review')}</span>
          <span className="text-xs text-text-muted mt-1 font-medium">
            {eveningComplete ? t('daily.log.completed') : t('daily.log.start_review')}
          </span>
        </button>
      </div>

      {/* Footer link to history log */}
      <div className="flex flex-wrap justify-between items-center gap-x-3 pt-3 border-t border-border/50 text-xs">
        <span className="text-text-muted">
          {morningComplete && eveningComplete
            ? t('daily.log.full_complete')
            : t('daily.log.both_rituals_hint')}
        </span>
        <button
          onClick={() => navigate('/day/history')}
          className="text-accent font-semibold hover:underline min-h-11 inline-flex items-center text-right"
        >
          {t('daily.log.view_history')}
        </button>
      </div>
    </div>
  )
}
