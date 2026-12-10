import { useState, useEffect } from 'react'
import { subDays } from 'date-fns'
import { useTranslation } from '../../i18n'
import { useAuth } from '../../hooks/useAuth'
import { useAppStore } from '../../store/useAppStore'
import { getUserLocalDate } from '../../lib/dateUtils'
import { supabase } from '../../lib/supabase'
import { CheckSquare, Square, Minus, ChevronLeft, ChevronRight, Calendar } from 'lucide-react'

interface HistoricalTask {
  id: string; title: string; completed: boolean
  skipped: boolean; priority: number | null; carried_from: string | null
}

const QUICK_JUMPS = [
  { labelKey: 'core.tasks.jump_yesterday', days: 1 },
  { labelKey: null, short: '2d', days: 2 },
  { labelKey: null, short: '3d', days: 3 },
  { labelKey: null, short: '1w', days: 7 },
  { labelKey: null, short: '2w', days: 14 },
  { labelKey: null, short: '1m', days: 30 },
] as const

export function TaskHistory() {
  const { t, formatDate } = useTranslation()
  const { user } = useAuth()
  const { timezone } = useAppStore()
  const today = getUserLocalDate(timezone)

  const [offset, setOffset] = useState(1)
  const [cache, setCache] = useState<Record<string, HistoricalTask[]>>({})
  const [loading, setLoading] = useState(false)

  const date = getUserLocalDate(timezone, subDays(new Date(today + 'T12:00:00'), offset))
  const tasks = cache[date] ?? null

  useEffect(() => {
    if (!user || cache[date] !== undefined) return
    setLoading(true)
    supabase.from('tasks').select('*').eq('user_id', user.id).eq('date', date).order('created_at')
      .then(({ data }) => {
        setCache(prev => ({ ...prev, [date]: (data ?? []) as HistoricalTask[] }))
        setLoading(false)
      })
  }, [date, user]) // eslint-disable-line react-hooks/exhaustive-deps

  const displayLabel = offset === 1 ? t('common.yesterday') : offset === 7 ? t('core.tasks.one_week_ago') : t('core.tasks.days_ago', { count: offset })
  const displayDay = formatDate(new Date(date + 'T12:00:00'), { weekday: 'long', day: 'numeric', month: 'short' })

  const completed = tasks?.filter(t => t.completed) ?? []
  const pending   = tasks?.filter(t => !t.completed && !t.skipped) ?? []
  const skipped   = tasks?.filter(t => t.skipped) ?? []

  return (
    <div className="space-y-4">
      {/* Date navigator */}
      <div className="flex items-center gap-3">
        <button type="button" aria-label={t('core.tasks.history_prev_day')} onClick={() => setOffset(o => o + 1)}
          className="w-11 h-11 rounded-xl bg-surface-2 border border-border flex items-center justify-center text-text-muted hover:text-text transition-colors focus-visible:outline-2 focus-visible:outline-accent">
          <ChevronLeft size={18} />
        </button>
        <div className="flex-1 text-center">
          <p className="text-sm font-medium text-text">{displayDay}</p>
          <p className="text-xs text-text-muted">{displayLabel}</p>
        </div>
        <button type="button" aria-label={t('core.tasks.history_next_day')} onClick={() => setOffset(o => Math.max(1, o - 1))} disabled={offset <= 1}
          className="w-11 h-11 rounded-xl bg-surface-2 border border-border flex items-center justify-center text-text-muted hover:text-text transition-colors disabled:opacity-30 focus-visible:outline-2 focus-visible:outline-accent">
          <ChevronRight size={18} />
        </button>
      </div>

      {/* Quick jumps */}
      <div className="flex gap-2">
        {QUICK_JUMPS.map(({ labelKey, days, ...rest }) => (
          <button key={days} type="button" aria-pressed={offset === days} aria-label={t('core.tasks.jump_days', { count: days })} onClick={() => setOffset(days)}
            className={`flex-1 py-2 text-xs font-medium rounded-lg border transition-colors ${
              offset === days
                ? 'bg-accent/15 border-accent/40 text-accent'
                : 'bg-surface-2 border-border text-text-muted hover:text-text'
            }`}>
            {labelKey ? t(labelKey) : ('short' in rest ? rest.short : '')}
          </button>
        ))}
      </div>

      {/* Content */}
      {loading ? (
        <div className="flex justify-center py-10">
          <div className="w-5 h-5 border-2 border-accent/30 border-t-accent rounded-full animate-spin" />
        </div>
      ) : tasks === null ? (
        <div className="py-10 text-center">
          <Calendar size={28} className="text-text-muted mx-auto mb-2" />
          <p className="text-sm text-text-muted">{t('core.tasks.select_day')}</p>
        </div>
      ) : tasks.length === 0 ? (
        <div className="py-10 text-center bg-surface-2 rounded-2xl border border-dashed border-border">
          <p className="text-sm text-text-muted">{t('core.tasks.no_tasks_recorded')}</p>
        </div>
      ) : (
        <div className="space-y-4">
          {/* Summary stats */}
          <div className="grid grid-cols-3 gap-2">
            {[
              { label: t('core.tasks.history_done'), count: completed.length, color: 'text-success', bg: 'bg-success/10 border-success/20' },
              { label: t('core.tasks.history_missed'), count: pending.length, color: 'text-text-muted', bg: 'bg-surface-2 border-border' },
              { label: t('tasks.skipped'), count: skipped.length, color: 'text-warning', bg: 'bg-warning/10 border-warning/20' },
            ].map(s => (
              <div key={s.label} className={`${s.bg} rounded-xl p-3 text-center border`}>
                <p className={`text-2xl font-display font-medium ${s.color}`}>{s.count}</p>
                <p className="text-xs text-text-muted mt-0.5">{s.label}</p>
              </div>
            ))}
          </div>

          {/* Read-only task list */}
          <div className="space-y-2">
            {tasks.map(task => (
              <div key={task.id}
                className={`flex items-center gap-3 px-3 py-2 rounded-xl border ${
                  task.completed ? 'bg-surface border-border/50 opacity-60'
                  : task.skipped  ? 'bg-surface border-border/40 opacity-40'
                  : 'bg-surface-2/50 border-border'
                }`}>
                {task.completed
                  ? <CheckSquare size={15} className="text-success flex-shrink-0" />
                  : task.skipped
                  ? <Minus size={15} className="text-warning flex-shrink-0" />
                  : <Square size={15} className="text-text-muted flex-shrink-0" />}
                <span className={`text-sm flex-1 min-w-0 truncate ${task.completed ? 'line-through text-text-muted' : 'text-text'}`}>
                  {task.title}
                </span>
                {task.carried_from && <span role="img" aria-label={t('core.tasks.carried_label')} title={t('core.tasks.carried_label')} className="text-xs text-text-muted flex-shrink-0">⟳</span>}
                {task.priority && <span className="text-xs text-accent flex-shrink-0 font-medium">P{task.priority}</span>}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
