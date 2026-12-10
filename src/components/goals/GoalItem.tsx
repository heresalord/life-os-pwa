import { useState } from 'react'
import type React from 'react'
import { useNavigate } from 'react-router-dom'
import {
  Plus,
  ChevronDown,
  ChevronUp,
  Check,
  Flame,
  Trash2,
  Calendar,
  Activity,
  Dumbbell,
  DollarSign,
  BookOpen,
  Briefcase,
  Users,
  Compass,
  Palette,
  Map,
  Target as TargetIcon,
  Milestone as MilestoneIcon,
  ChevronRight,
  Clock,
  RefreshCw,
} from 'lucide-react'
import { useGoalMutations } from '../../hooks/useGoalMutations'
import { useHabitLogsQuery, useMilestonesQuery } from '../../hooks/useGoalsQuery'
import { useGoalEventsQuery } from '../../hooks/useGoalEventsQuery'
import { useProjectsQuery } from '../../hooks/useProjectsQuery'
import { haptic } from '../../lib/haptic'
import type { Goal } from '../../types/models'
import clsx from 'clsx'
import { startOfWeek, endOfWeek, eachDayOfInterval, format, isSameDay } from 'date-fns'
import { useTranslation, parseLocalizedNumber } from '../../i18n'
import { useUserSettings } from '../../hooks/useUserSettings'
import { ConfirmDialog } from '../ConfirmDialog'

const CATEGORY_ICONS: Record<string, React.ComponentType<{ size?: number; className?: string }>> = {
  Health: Activity,
  Fitness: Dumbbell,
  Finance: DollarSign,
  Learning: BookOpen,
  Career: Briefcase,
  Relationships: Users,
  Mindfulness: Compass,
  Creative: Palette,
  Travel: Map,
  Routine: Calendar,
}

function getCategoryIcon(catName: string | null): React.ComponentType<{ size?: number; className?: string }> {
  if (!catName) return TargetIcon
  return CATEGORY_ICONS[catName] || TargetIcon
}

const CATEGORY_COLORS: Record<string, string> = {
  Health: 'text-info bg-info/10 border-info/20',
  Fitness: 'text-danger bg-danger/10 border-danger/20',
  Finance: 'text-success bg-success/10 border-success/20',
  Learning: 'text-accent bg-accent/10 border-accent/20',
  Career: 'text-warning bg-warning/10 border-warning/20',
  Relationships: 'text-info bg-info/10 border-info/20',
  Mindfulness: 'text-accent bg-accent/10 border-accent/20',
  Creative: 'text-warning bg-warning/10 border-warning/20',
  Travel: 'text-success bg-success/10 border-success/20',
  Routine: 'text-accent bg-accent/10 border-accent/20',
}

export function GoalItem({ goal }: { goal: Goal }) {
  const { t, formatNumber, formatPercent, formatDate } = useTranslation()
  const { data: settings } = useUserSettings()
  const currency = settings?.currency ?? 'USD'
  const [confirmDelete, setConfirmDelete] = useState(false)
  const navigate = useNavigate()
  const {
    updateGoal,
    deleteGoal,
    addEvent,
    addHabitLog,
    deleteHabitLog,
    toggleMilestone
  } = useGoalMutations()

  const [expanded, setExpanded] = useState(false)
  const { data: projects } = useProjectsQuery()
  const linkedProject = projects?.find(p => p.id === goal.project_id)
  const [logValue, setLogValue] = useState('1')
  const [showLog, setShowLog] = useState(false)

  // Fetch sub-data based on tracker type
  const { data: milestones = [] } = useMilestonesQuery(goal.tracker_type === 'project' ? goal.id : undefined)
  const { data: habitLogs = [] } = useHabitLogsQuery(goal.tracker_type === 'habit' ? goal.id : undefined)
  const { data: events = [] } = useGoalEventsQuery(
    (goal.tracker_type === 'target' || goal.tracker_type === 'average') ? [goal.id] : []
  )

  // 1. Calculate values based on tracker type
  const targetVal = goal.target || 1

  // Target tracker: sum of events
  const targetProgress = events
    .filter(e => e.goal_id === goal.id)
    .reduce((sum, e) => {
      if (e.event_type === 'add')      return sum + (e.value || 0)
      if (e.event_type === 'subtract') return sum - (e.value || 0)
      return sum
    }, 0)

  // Average tracker: average of events
  const avgLogs = events.filter(e => e.goal_id === goal.id)
  const averageProgress = avgLogs.length
    ? Math.round((avgLogs.reduce((sum, e) => sum + e.value, 0) / avgLogs.length) * 10) / 10
    : 0

  // Project tracker: percentage of completed milestones
  const totalMilestones = milestones.length
  const completedMilestones = milestones.filter(m => m.completed).length
  const projectPct = totalMilestones > 0 ? Math.round((completedMilestones / totalMilestones) * 100) : 0

  // Overall progress percentage for visual progress bars
  const pct =
    goal.tracker_type === 'target' ? Math.min(Math.round((targetProgress / targetVal) * 100), 100)
    : goal.tracker_type === 'average' ? Math.min(Math.round((averageProgress / targetVal) * 100), 100)
    : goal.tracker_type === 'project' ? projectPct
    : 0

  const isComplete =
    goal.tracker_type === 'target' ? targetProgress >= targetVal
    : goal.tracker_type === 'average' ? averageProgress >= targetVal
    : goal.tracker_type === 'project' ? (totalMilestones > 0 && completedMilestones === totalMilestones)
    : goal.tracker_type === 'habit' ? goal.habit_streak > 0 && goal.last_checkin === format(new Date(), 'yyyy-MM-dd')
    : false

  // Format unit label
  const unitLabel =
    goal.measurement_type === 'currency' ? currency
    : goal.measurement_type === 'time' ? t('domains.goals.unitHours')
    : goal.measurement_type === 'percentage' ? '%'
    : t('domains.goals.unitUnits')

  // Categories & Icons
  const CatIcon = getCategoryIcon(goal.category)
  const catColor = CATEGORY_COLORS[goal.category || ''] || 'text-text-secondary bg-surface-2 border-border/40'

  // Toggle habit check-in for a specific date in the week grid
  const handleHabitToggle = (dateStr: string, currentStatus: 'check' | 'fail' | 'none') => {
    haptic('light')
    if (currentStatus === 'none') {
      // none -> check
      addHabitLog.mutate({ goal_id: goal.id, date: dateStr, value: 1 })
    } else if (currentStatus === 'check') {
      // check -> fail
      addHabitLog.mutate({ goal_id: goal.id, date: dateStr, value: 0 })
    } else {
      // fail -> none (delete)
      deleteHabitLog.mutate({ goal_id: goal.id, date: dateStr })
    }
  }

  // Handle Target/Average value logging
  const handleLog = (direction: 'add' | 'subtract') => {
    const val = parseLocalizedNumber(logValue) || 1
    if (val <= 0) return
    haptic('medium')
    addEvent.mutate({
      goal_id: goal.id,
      date: format(new Date(), 'yyyy-MM-dd'),
      value: val,
      event_type: direction
    })
    setShowLog(false)
  }

  const handleMarkComplete = () => {
    updateGoal.mutate({ id: goal.id, updates: { is_completed: true, state: 'completed' } })
  }

  const handleArchive = () => {
    updateGoal.mutate({ id: goal.id, updates: { state: 'abandoned' } })
  }

  const handleReactivate = () => {
    haptic('success')
    updateGoal.mutate({ id: goal.id, updates: { state: 'active', updated_at: new Date().toISOString() } })
  }

  // Weekdays grid calculator for Habit (Mon -> Sun of current week)
  const renderWeeklyGrid = () => {
    const start = startOfWeek(new Date(), { weekStartsOn: 1 }) // Monday
    const end = endOfWeek(new Date(), { weekStartsOn: 1 }) // Sunday
    const days = eachDayOfInterval({ start, end })

    return (
      <div className="grid grid-cols-7 gap-1 mt-3">
        {days.map(d => {
          const dateStr = format(d, 'yyyy-MM-dd')
          const log = habitLogs.find(l => l.date === dateStr)
          
          const status = log === undefined ? 'none' : log.value === 1 ? 'check' : 'fail'
          const label = formatDate(d, { weekday: 'narrow' })
          const isTodayDate = isSameDay(d, new Date())

          return (
            <button
              key={dateStr}
              type="button"
              aria-pressed={status === 'check'}
              aria-label={t('domains.goals.habitDay', { date: formatDate(d, { weekday: 'long', month: 'long', day: 'numeric' }), status: t(status === 'check' ? 'domains.goals.statusChecked' : status === 'fail' ? 'domains.goals.statusMissed' : 'domains.goals.statusPending') })}
              onClick={() => handleHabitToggle(dateStr, status)}
              className={clsx(
                'flex flex-col items-center justify-center p-2 rounded-xl border text-xs font-bold transition-all duration-200 aspect-square',
                status === 'check' ? 'bg-success/15 border-success/40 text-success'
                : status === 'fail' ? 'bg-danger/15 border-danger/40 text-danger'
                : 'bg-surface-2 border-border/80 text-text-muted hover:border-text-secondary hover:text-text',
                isTodayDate && 'ring-2 ring-accent ring-offset-2 ring-offset-bg'
              )}
            >
              <span className="uppercase text-xs opacity-60 tracking-wider mb-1">{label}</span>
              <span className="text-xs">
                {status === 'check' ? '✓' : status === 'fail' ? '✗' : '-'}
              </span>
            </button>
          )
        })}
      </div>
    )
  }

  // At-risk: habit with 0 check-ins in last 3 days (but has a streak > 0)
  const last3 = [1, 2, 3].map(n => {
    const d = new Date(); d.setDate(d.getDate() - n); return format(d, 'yyyy-MM-dd')
  })
  const isAtRisk = goal.tracker_type === 'habit' &&
    (goal.habit_streak ?? 0) > 0 &&
    !last3.some(d => habitLogs.find(l => l.date === d && l.value === 1))

  const isArchived = goal.state === 'archived'

  return (
    <div className={clsx(
      'bg-surface border rounded-2xl p-4 flex flex-col justify-between transition-all duration-300 shadow-[var(--shadow-card)] relative overflow-hidden group',
      isArchived ? 'border-border/50 opacity-70'
      : isComplete ? 'border-success/30 ring-1 ring-success/10'
      : isAtRisk ? 'border-warning/50 animate-pulse'
      : 'border-border'
    )}>
      {/* Top badges */}
      <div className="flex items-center justify-between gap-2 mb-3">
        <div className="flex items-center gap-2 min-w-0">
          <span className={clsx(
            'flex items-center gap-1 text-xs font-bold px-2 py-0.5 rounded-full border flex-shrink-0',
            catColor
          )}>
            <CatIcon size={10} />
            {goal.category ? t(`goals.categories.${goal.category}`, goal.category) : t('domains.goals.general')}
          </span>
          {isArchived && (
            <span className="text-xs font-bold px-2 py-0.5 rounded-full border border-text-muted/30 bg-surface-2 text-text-muted flex items-center gap-1 flex-shrink-0">
              <Clock size={9} /> {t('domains.goals.stateArchived')}
            </span>
          )}
          {linkedProject && (
            <span className="text-xs font-bold px-2 py-0.5 rounded-full border border-accent/20 bg-accent/5 text-accent truncate max-w-[100px]" title={t('domains.goals.projectBadge', { name: linkedProject.name })}>
              {linkedProject.name}
            </span>
          )}
          {isAtRisk && !isArchived && (
            <span className="text-xs font-bold px-2 py-0.5 rounded-full border border-danger/20 bg-danger/5 text-danger animate-pulse flex-shrink-0">
              {t('domains.goals.atRisk')}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          <span className="text-xs font-bold text-text-secondary uppercase bg-surface-2 border border-border px-2 py-0.5 rounded-full tracking-wider">
            {t(`domains.goals.type${goal.tracker_type[0].toUpperCase()}${goal.tracker_type.slice(1)}`)}
          </span>
          <button
            onClick={() => navigate(`/goals/${goal.id}`)}
            className="text-text-secondary hover:text-accent p-2 min-w-11 min-h-11 flex items-center justify-center rounded-full hover:bg-surface-2 transition-colors"
            title={t('domains.goals.viewDetails')} aria-label={t('domains.goals.viewDetails')}
          >
            <ChevronRight size={15} />
          </button>
        </div>
      </div>

      {/* Core card body */}
      <div className="flex justify-between items-start gap-4 flex-1">
        <div className="flex-1 cursor-pointer min-w-0" onClick={() => navigate(`/goals/${goal.id}`)}>
          <h3 className="text-sm font-semibold text-text group-hover:text-accent transition-colors leading-snug flex flex-wrap items-center gap-1">
            {goal.name}
            {isComplete && (
              <span className="text-xs font-bold px-2 py-0.5 rounded bg-success/15 text-success">
                {t('domains.goals.doneBadge')}
              </span>
            )}
          </h3>

          {/* Target/Average Stats */}
          {goal.tracker_type === 'target' && (
            <p className="text-xs text-text-muted mt-1">
              <span className="font-semibold text-text-secondary">{formatNumber(targetProgress)}</span> / {formatNumber(targetVal)} {unitLabel}
            </p>
          )}

          {goal.tracker_type === 'average' && (
            <p className="text-xs text-text-muted mt-1">
              {t('domains.goals.currentAverageLine', { value: formatNumber(averageProgress), unit: unitLabel, target: formatNumber(targetVal) })}
            </p>
          )}

          {goal.tracker_type === 'project' && (
            <p className="text-xs text-text-muted mt-1">
              {t('domains.goals.milestonesLine', { done: completedMilestones, total: totalMilestones })}
            </p>
          )}

          {/* Habit Streak Display (Display Font) */}
          {goal.tracker_type === 'habit' && (
            <div className="flex items-baseline gap-1 mt-1 text-warning">
              <Flame size={15} className="fill-warning animate-pulse inline self-center mr-0.5" />
              <span className="text-xs text-text-muted uppercase tracking-wider font-semibold ml-1">{t('domains.goals.dayStreak', { count: goal.habit_streak ?? 0 })}</span>
            </div>
          )}
        </div>

        {/* Hero Progress Ring on Right (non-habit types) */}
        {(goal.tracker_type === 'target' || goal.tracker_type === 'average' || goal.tracker_type === 'project') && (
          <div role="img" aria-label={t('domains.goals.progressRing', { percent: formatPercent(pct / 100) })} className="relative w-14 h-14 flex-shrink-0">
            <svg viewBox="0 0 36 36" className="w-full h-full -rotate-90">
              <circle cx="18" cy="18" r="16" fill="none" stroke="currentColor" className="text-surface-2" strokeWidth="3" />
              <circle cx="18" cy="18" r="16" fill="none" stroke="currentColor"
                className={clsx(isComplete ? 'text-success' : 'text-accent')}
                strokeWidth="3"
                strokeDasharray={`${(pct / 100) * 100.5} 100.5`}
                strokeLinecap="round"
                style={{ transition: 'stroke-dasharray 400ms ease' }}
              />
            </svg>
            <div className="absolute inset-0 flex items-center justify-center text-xs font-bold font-display text-text">
              {formatPercent(pct / 100)}
            </div>
          </div>
        )}
      </div>

      {/* Dynamic Visual Tracker */}
      {goal.tracker_type === 'habit' && (
        <div className="mt-2">
          {renderWeeklyGrid()}
        </div>
      )}


      {/* Top 3 Milestones check-off for projects */}
      {goal.tracker_type === 'project' && milestones.length > 0 && (
        <div className="mt-4 space-y-1 bg-surface-2/40 border border-border/40 p-3 rounded-xl">
          <p className="text-xs font-bold text-text-secondary uppercase tracking-wider mb-2 flex items-center gap-1">
            <MilestoneIcon size={9} /> {t('domains.goals.milestonesQuick')}
          </p>
          {milestones.slice(0, 3).map(m => (
            <button
              key={m.id}
              aria-pressed={m.completed}
              aria-label={t('domains.goals.toggleMilestone', { title: m.title })}
              onClick={() => toggleMilestone.mutate({ id: m.id, completed: !m.completed })}
              className="w-full flex items-center gap-2 text-left text-xs text-text hover:bg-surface rounded-lg p-2 transition-colors border border-transparent hover:border-border/50"
            >
              <div className={clsx(
                'w-3.5 h-3.5 rounded border flex items-center justify-center flex-shrink-0 transition-colors',
                m.completed ? 'bg-success border-success text-bg' : 'border-border bg-surface'
              )}>
                {m.completed && <Check size={10} strokeWidth={3} />}
              </div>
              <span className={clsx(
                'truncate flex-1',
                m.completed && 'line-through text-text-muted'
              )}>
                {m.title}
              </span>
            </button>
          ))}
          {milestones.length > 3 && (
            <button
              onClick={() => navigate(`/goals/${goal.id}`)}
              className="text-xs text-accent font-semibold hover:underline mt-1 block pl-1"
            >
              {t('domains.goals.moreMilestones', { count: milestones.length - 3 })}
            </button>
          )}
        </div>
      )}

      {/* SMART Info block ( measurable target + deadline ) */}
      <div className="mt-4 pt-4 border-t border-border/50 flex items-center justify-between text-xs text-text-muted">
        <span className="flex items-center gap-2 truncate max-w-[60%]">
          <TargetIcon size={12} className="text-text-muted flex-shrink-0" /> <span className="truncate">{t('domains.goals.targetLine', { value: formatNumber(targetVal), unit: goal.measurement_type !== 'binary' ? unitLabel : '' })}</span>
        </span>
        {goal.end_date ? (
          <span className="flex items-center gap-2 flex-shrink-0 text-text-secondary">
            <Calendar size={12} className="text-text-muted flex-shrink-0" /> {formatDate(new Date(goal.end_date + 'T12:00:00'))}
          </span>
        ) : (
          <span className="text-xs opacity-60">{t('domains.goals.noDeadline')}</span>
        )}
      </div>

      {/* Quick Add log panel for Target and Average (hidden when archived) */}
      {(goal.tracker_type === 'target' || goal.tracker_type === 'average') && !isComplete && !isArchived && (
        <div className="absolute right-3 bottom-[48px]">
          <button
            onClick={() => setShowLog(v => !v)}
            className="w-11 h-11 rounded-full bg-accent/10 border border-accent/20 text-accent flex items-center justify-center hover:bg-accent/20 hover:scale-105 active:scale-95 transition-all shadow-sm"
            title={t('domains.goals.logProgress')} aria-label={t('domains.goals.logProgress')} aria-expanded={showLog}
          >
            <Plus size={15} strokeWidth={2.5} />
          </button>
        </div>
      )}

      {showLog && !isArchived && (
        <div className="mt-3 pt-3 border-t border-border/50 flex items-center gap-2 animate-in slide-in-from-bottom-2 duration-200">
          <input
            type="text"
            inputMode="decimal"
            aria-label={t('domains.goals.logProgress')}
            value={logValue}
            onChange={e => setLogValue(e.target.value)}
            className="flex-1 min-w-0 bg-surface-2 border border-border rounded-lg px-3 py-2 text-xs text-text focus:border-accent text-center"
          />
          <span className="text-xs text-text-muted">{unitLabel}</span>
          <button
            onClick={() => handleLog('subtract')}
            className="px-3 py-2 rounded-lg bg-danger/10 text-danger hover:bg-danger/20 transition-colors text-xs font-semibold"
          >
            {t('domains.goals.minus')}
          </button>
          <button
            onClick={() => handleLog('add')}
            className="px-3 py-2 rounded-lg bg-success/10 text-success hover:bg-success/20 transition-colors text-xs font-semibold"
          >
            {t('domains.goals.add')}
          </button>
        </div>
      )}

      {/* Actions footer */}
      {isArchived ? (
        // Archived goals: only Reactivate + Delete
        <div className="mt-3 pt-3 border-t border-border/40 flex items-center gap-2">
          <button aria-label={t('domains.goals.reactivate')}
            onClick={handleReactivate}
            className="flex-1 py-2 min-h-11 text-xs font-bold text-accent bg-accent/10 border border-accent/20 rounded-xl hover:bg-accent/20 transition-colors flex items-center justify-center gap-1"
          >
            <RefreshCw size={10} /> {t('domains.goals.reactivate')}
          </button>
          <button
            onClick={() => setConfirmDelete(true)}
            className="p-2 min-w-11 min-h-11 flex items-center justify-center text-danger bg-danger/10 border border-danger/20 rounded-xl hover:bg-danger/20 transition-colors"
            title={t('common.delete')} aria-label={t('common.delete')}
          >
            <Trash2 size={12} />
          </button>
        </div>
      ) : (
        <>
          {/* Expand controls for other actions */}
          <div className="mt-3 flex justify-end">
            <button
              aria-expanded={expanded}
              onClick={() => setExpanded(v => !v)}
              className="text-xs font-semibold text-text-muted hover:text-text flex items-center gap-1 transition-colors"
            >
              {expanded ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
              {t(expanded ? 'domains.goals.hideActions' : 'domains.goals.moreActions')}
            </button>
          </div>

          {expanded && (
            <div className="mt-2 pt-2 border-t border-border/40 flex items-center gap-2 animate-in fade-in duration-200">
              {!isComplete && (
                <button aria-label={t('domains.goals.complete')}
                  onClick={handleMarkComplete}
                  className="flex-1 py-2 min-h-11 text-xs font-bold text-success bg-success/10 border border-success/20 rounded-xl hover:bg-success/20 transition-colors text-center"
                >
                  {t('domains.goals.complete')}
                </button>
              )}
              <button aria-label={t('common.archive')}
                onClick={handleArchive}
                className="flex-1 py-2 min-h-11 text-xs font-bold text-text-secondary bg-surface-2 border border-border rounded-xl hover:text-text hover:bg-muted transition-colors text-center"
              >
                {t('common.archive')}
              </button>
              <button
                onClick={() => setConfirmDelete(true)}
                className="p-2 min-w-11 min-h-11 flex items-center justify-center text-danger bg-danger/10 border border-danger/20 rounded-xl hover:bg-danger/20 transition-colors"
                title={t('common.delete')} aria-label={t('common.delete')}
              >
                <Trash2 size={12} />
              </button>
            </div>
          )}
        </>
      )}
      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title={t('domains.goals.deleteGoalQ')}
        description={t('domains.goals.deleteGoalBody', { name: goal.name })}
        confirmLabel={t('common.delete')}
        cancelLabel={t('common.cancel')}
        danger
        onConfirm={() => deleteGoal.mutate(goal.id)}
      />
    </div>
  )
}
