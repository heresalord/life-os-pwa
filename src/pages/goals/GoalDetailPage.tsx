import { useState, useMemo, useId } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import {
  ChevronLeft,
  Edit2,
  Trash2,
  Save,
  Check,
  Flame,
  Activity,
  Dumbbell,
  DollarSign,
  BookOpen,
  Briefcase,
  Users,
  Compass,
  Palette,
  Map as MapIcon,
  Calendar as CalendarIcon,
  Target as TargetIcon,
  Milestone as MilestoneIcon,
  TrendingUp,
  Clock
} from 'lucide-react'
import { useGoalQuery, useHabitLogsQuery, useMilestonesQuery } from '../../hooks/useGoalsQuery'
import { useGoalEventsQuery } from '../../hooks/useGoalEventsQuery'
import { useGoalMutations } from '../../hooks/useGoalMutations'
import { useProjectsQuery } from '../../hooks/useProjectsQuery'
import { startOfWeek, endOfWeek, eachDayOfInterval, format, subDays, parseISO, differenceInCalendarDays } from 'date-fns'
import clsx from 'clsx'
import { haptic } from '../../lib/haptic'
import { Lock } from 'lucide-react'
import { useTranslation, parseLocalizedNumber, localizedWeekdayNames } from '../../i18n'
import { useUserSettings } from '../../hooks/useUserSettings'
import { ConfirmDialog } from '../../components/ConfirmDialog'

// A missed day freezes (becomes permanently uneditable) once this many days
// have passed without a check-in.
const FREEZE_AFTER_DAYS = 3

const CATEGORY_ICONS: Record<string, any> = {
  Health: Activity,
  Fitness: Dumbbell,
  Finance: DollarSign,
  Learning: BookOpen,
  Career: Briefcase,
  Relationships: Users,
  Mindfulness: Compass,
  Creative: Palette,
  Travel: MapIcon,
  Routine: CalendarIcon,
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

const DAY_VALUES = [0, 1, 2, 3, 4, 5, 6]

export function GoalDetailPage() {
  const { t, locale, formatNumber, formatDate, formatTime } = useTranslation()
  const uid = useId()
  const { data: settings } = useUserSettings()
  const currency = settings?.currency ?? 'USD'
  const [confirmDelete, setConfirmDelete] = useState(false)
  const dayValues = locale === 'fr' ? [1, 2, 3, 4, 5, 6, 0] : DAY_VALUES
  const weekdayLabel = (value: number, style: 'narrow' | 'long') =>
    formatDate(new Date(2024, 0, 1 + ((value + 6) % 7)), { weekday: style })
  const { id = '' } = useParams<{ id: string }>()
  const navigate = useNavigate()

  // Queries
  const { data: goal, isLoading: goalLoading } = useGoalQuery(id)
  const { data: habitLogs = [] } = useHabitLogsQuery(id)
  const { data: milestones = [] } = useMilestonesQuery(id)
  const { data: events = [] } = useGoalEventsQuery([id])

  // Scope shared project variables
  const totalMilestones = milestones.length
  const completedMilestones = milestones.filter(m => m.completed).length

  // Mutations
  const {
    updateGoal,
    deleteGoal,
    addEvent,
    addHabitLog,
    deleteHabitLog,
    addMilestone,
    toggleMilestone,
    deleteMilestone
  } = useGoalMutations()

  // Edit form states
  const [isEditing, setIsEditing] = useState(false)
  const [editName, setEditName] = useState('')
  const [editTarget, setEditTarget] = useState('10')
  const [editCategory, setEditCategory] = useState('Health')
  const [editTrackerType, setEditTrackerType] = useState<'target' | 'habit' | 'average' | 'project'>('target')
  const [editMeasurementType, setEditMeasurementType] = useState<'count' | 'currency' | 'time' | 'percentage' | 'binary'>('count')
  const [editStartDate, setEditStartDate] = useState('')
  const [editEndDate, setEditEndDate] = useState('')
  const [editHabitFreq, setEditHabitFreq] = useState<'daily' | 'weekly'>('daily')
  const [editHabitDays, setEditHabitDays] = useState<number[]>([])
  const [editState, setEditState] = useState<'active' | 'paused' | 'completed' | 'abandoned' | 'archived'>('active')
  const [editProjectId, setEditProjectId] = useState('')

  const { data: projects } = useProjectsQuery()
  const linkedProject = useMemo(() => projects?.find(p => p.id === goal?.project_id), [projects, goal?.project_id])

  // Log progress state (Target / Average)
  const [logVal, setLogVal] = useState('1')
  const [logNote, setLogNote] = useState('')

  // New milestone state
  const [newMilestoneTitle, setNewMilestoneTitle] = useState('')
  const [newMilestoneDueDate, setNewMilestoneDueDate] = useState('')

  // Init form values
  const startEditing = () => {
    if (!goal) return
    setEditName(goal.name)
    setEditTarget(formatNumber(goal.target || 10, { maximumFractionDigits: 2 }))
    setEditCategory(goal.category || 'Health')
    setEditTrackerType(goal.tracker_type)
    setEditMeasurementType(goal.measurement_type)
    setEditStartDate(goal.start_date || '')
    setEditEndDate(goal.end_date || '')
    setEditState(goal.state)
    setEditProjectId(goal.project_id || '')
    if (goal.habit_schedule && typeof goal.habit_schedule === 'object') {
      const hs = goal.habit_schedule as any
      setEditHabitFreq(hs.frequency || 'daily')
      setEditHabitDays(Array.isArray(hs.days) ? hs.days : [])
    } else {
      setEditHabitFreq('daily')
      setEditHabitDays([])
    }
    setIsEditing(true)
  }

  const handleSave = async () => {
    if (!editName.trim()) return
    await updateGoal.mutateAsync({
      id: id,
      updates: {
        name: editName.trim(),
        target: editTrackerType === 'habit' ? 1 : parseLocalizedNumber(editTarget) || 0,
        tracker_type: editTrackerType,
        measurement_type: editTrackerType === 'habit' ? 'binary' : editMeasurementType,
        category: editCategory,
        start_date: editStartDate || null,
        end_date: editEndDate || null,
        state: editState,
        is_completed: editState === 'completed',
        project_id: editProjectId || null,
        habit_schedule: editTrackerType === 'habit' ? {
          frequency: editHabitFreq,
          days: editHabitDays
        } : undefined
      }
    })
    setIsEditing(false)
  }

  const handleDelete = () => setConfirmDelete(true)

  // Quick action logs (Target/Average)
  const handleQuickLog = (direction: 'add' | 'subtract') => {
    const val = parseLocalizedNumber(logVal) || 1
    if (val <= 0) return
    haptic('success')
    addEvent.mutate({
      goal_id: id,
      date: format(new Date(), 'yyyy-MM-dd'),
      value: val,
      event_type: direction,
      note: logNote.trim() || undefined
    })
    setLogVal('1')
    setLogNote('')
  }

  // Quick milestone creation
  const handleAddMilestone = (e: React.FormEvent) => {
    e.preventDefault()
    if (!newMilestoneTitle.trim()) return
    haptic('success')
    addMilestone.mutate({
      goal_id: id,
      title: newMilestoneTitle.trim(),
      due_date: newMilestoneDueDate || undefined
    })
    setNewMilestoneTitle('')
    setNewMilestoneDueDate('')
  }

  // Process data for charts
  const progressSum = useMemo(() => {
    return events
      .filter(e => e.goal_id === id)
      .reduce((sum, e) => {
        if (e.event_type === 'add')      return sum + (e.value || 0)
        if (e.event_type === 'subtract') return sum - (e.value || 0)
        return sum
      }, 0)
  }, [events, id])

  const rollingAverage = useMemo(() => {
    const logs = events.filter(e => e.goal_id === id)
    if (!logs.length) return 0
    return Math.round((logs.reduce((sum, e) => sum + e.value, 0) / logs.length) * 10) / 10
  }, [events, id])

  const unitLabel =
    goal?.measurement_type === 'currency' ? currency
    : goal?.measurement_type === 'time' ? t('domains.goals.unitHours')
    : goal?.measurement_type === 'percentage' ? '%'
    : t('domains.goals.unitUnits')

  // Render Premium SVG Chart based on tracker type
  const renderChart = () => {
    if (!goal) return null

    const W = 500, H = 200

    if (goal.tracker_type === 'target') {
      // Cumulative Line Chart towards target
      // Sort events by date ascending
      const sortedEvents = [...events].filter(e => e.goal_id === goal.id).reverse()
      
      let runningSum = 0
      const chartPoints = sortedEvents.map((e) => {
        if (e.event_type === 'add') runningSum += e.value
        else if (e.event_type === 'subtract') runningSum -= e.value
        return { val: runningSum, date: e.date, label: formatDate(parseISO(e.date), { month: 'short', day: 'numeric' }) }
      })

      if (chartPoints.length < 2) {
        return (
          <div className="flex flex-col items-center justify-center p-8 bg-surface-2 border border-dashed border-border rounded-2xl text-text-muted text-xs">
            <TrendingUp size={30} className="opacity-40 mb-2" />
            <span>{t('domains.goals.notEnoughCumulative')}</span>
          </div>
        )
      }

      const maxVal = Math.max(goal.target || 10, ...chartPoints.map(p => p.val)) * 1.15
      const getX = (index: number) => (index / (chartPoints.length - 1)) * W
      const getY = (val: number) => H - (val / maxVal) * H

      const points = chartPoints.map((p, i) => `${getX(i)},${getY(p.val)}`).join(' ')
      const targetY = getY(goal.target || 10)

      return (
        <div className="bg-surface border border-border rounded-2xl p-4.5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold text-text-secondary uppercase tracking-wider">{t('domains.goals.progressPath')}</h3>
            <span className="text-xs font-semibold text-text-muted">{t('domains.goals.targetLine', { value: formatNumber(goal.target ?? 0), unit: unitLabel })}</span>
          </div>
          <div className="relative">
            <svg role="img" aria-label={t('domains.goals.chartSummaryTarget', { value: formatNumber(progressSum), unit: unitLabel, target: formatNumber(goal.target ?? 0) })} viewBox={`0 0 ${W} ${H}`} className="w-full h-44 overflow-visible">
              {/* Target Line */}
              <line x1="0" y1={targetY} x2={W} y2={targetY} stroke="var(--theme-danger)" strokeWidth="1.5" strokeDasharray="5 5" />
              <text x={W - 10} y={targetY - 5} textAnchor="end" fill="var(--theme-danger)" className="text-xs font-bold">{t('domains.goals.chartTarget')}</text>

              {/* Grid Lines */}
              {[0.25, 0.5, 0.75].map((ratio, i) => {
                const y = H * ratio
                return <line key={i} x1="0" y1={y} x2={W} y2={y} stroke="var(--theme-border)" strokeWidth="0.5" strokeDasharray="4 4" />
              })}

              {/* Area Path */}
              <path
                d={`M 0,${H} ${chartPoints.map((p, i) => `L ${getX(i)},${getY(p.val)}`).join(' ')} L ${getX(chartPoints.length - 1)},${H} Z`}
                fill="var(--theme-accent)"
                fillOpacity="0.06"
              />

              {/* Progress Line */}
              <polyline points={points} fill="none" stroke="var(--theme-accent)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />

              {/* Point Circles */}
              {chartPoints.map((p, i) => (
                <circle
                  key={i}
                  cx={getX(i)}
                  cy={getY(p.val)}
                  r="4"
                  fill="var(--theme-bg)"
                  stroke="var(--theme-accent)"
                  strokeWidth="2"
                  className="cursor-pointer hover:r-5 transition-all"
                >
                  <title>{formatDate(parseISO(p.date))}: {formatNumber(p.val)} {unitLabel}</title>
                </circle>
              ))}
            </svg>
            {/* X Axis Labels */}
            <div className="flex justify-between text-xs text-text-muted mt-2 px-1">
              <span>{chartPoints[0].label}</span>
              {chartPoints.length > 2 && <span>{chartPoints[Math.floor(chartPoints.length / 2)].label}</span>}
              <span>{chartPoints[chartPoints.length - 1].label}</span>
            </div>
          </div>
        </div>
      )
    }

    if (goal.tracker_type === 'average') {
      // Rolling average daily values chart
      const sortedEvents = [...events].filter(e => e.goal_id === goal.id).reverse()

      if (sortedEvents.length < 2) {
        return (
          <div className="flex flex-col items-center justify-center p-8 bg-surface-2 border border-dashed border-border rounded-2xl text-text-muted text-xs">
            <TrendingUp size={30} className="opacity-40 mb-2" />
            <span>{t('domains.goals.notEnoughAverage')}</span>
          </div>
        )
      }

      const maxVal = Math.max(goal.target || 10, ...sortedEvents.map(e => e.value)) * 1.15
      const getX = (index: number) => (index / (sortedEvents.length - 1)) * W
      const getY = (val: number) => H - (val / maxVal) * H

      const avgY = getY(rollingAverage)
      const targetY = getY(goal.target || 10)

      return (
        <div className="bg-surface border border-border rounded-2xl p-4.5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold text-text-secondary uppercase tracking-wider">{t('domains.goals.entriesAverages')}</h3>
            <span className="text-xs font-semibold text-text-muted">{t('domains.goals.rollingAverage', { value: formatNumber(rollingAverage), unit: unitLabel })}</span>
          </div>
          <div className="relative">
            <svg role="img" aria-label={t('domains.goals.chartSummaryAverage', { value: formatNumber(rollingAverage), unit: unitLabel, target: formatNumber(goal.target ?? 0) })} viewBox={`0 0 ${W} ${H}`} className="w-full h-44 overflow-visible">
              {/* Target Line */}
              <line x1="0" y1={targetY} x2={W} y2={targetY} stroke="var(--theme-danger)" strokeWidth="1" strokeDasharray="5 5" />
              <text x={10} y={targetY - 5} fill="var(--theme-danger)" className="text-xs font-bold">{t('domains.goals.chartTargetValue', { value: formatNumber(goal.target ?? 0) })}</text>

              {/* Rolling Average Line */}
              <line x1="0" y1={avgY} x2={W} y2={avgY} stroke="var(--theme-success)" strokeWidth="1.5" />
              <text x={W - 10} y={avgY - 5} textAnchor="end" fill="var(--theme-success)" className="text-xs font-bold">{t('domains.goals.chartRollingAvg', { value: formatNumber(rollingAverage) })}</text>

              {/* Bars for individual logs */}
              {sortedEvents.map((e, i) => {
                const x = getX(i)
                const y = getY(e.value)
                return (
                  <rect
                    key={i}
                    x={x - 3}
                    y={y}
                    width="6"
                    height={H - y}
                    fill="var(--theme-accent)"
                    fillOpacity="0.25"
                    rx="1"
                  />
                )
              })}

              {/* Point Circles */}
              {sortedEvents.map((e, i) => (
                <circle
                  key={i}
                  cx={getX(i)}
                  cy={getY(e.value)}
                  r="3.5"
                  fill="var(--theme-accent)"
                />
              ))}
            </svg>
            <div className="flex justify-between text-xs text-text-muted mt-2 px-1">
              <span>{formatDate(parseISO(sortedEvents[0].date), { month: 'short', day: 'numeric' })}</span>
              {sortedEvents.length > 2 && <span>{formatDate(parseISO(sortedEvents[Math.floor(sortedEvents.length / 2)].date), { month: 'short', day: 'numeric' })}</span>}
              <span>{formatDate(parseISO(sortedEvents[sortedEvents.length - 1].date), { month: 'short', day: 'numeric' })}</span>
            </div>
          </div>
        </div>
      )
    }

    if (goal.tracker_type === 'habit') {
      // Premium Calendar Heatmap (Last 20 weeks)
      const numWeeks = 20
      const today = new Date()
      const todayStr = format(today, 'yyyy-MM-dd')
      // Week starts on Mon (1)
      const start = startOfWeek(subDays(today, numWeeks * 7), { weekStartsOn: 1 })
      const end = endOfWeek(today, { weekStartsOn: 1 })
      const days = eachDayOfInterval({ start, end })

      const logsMap = new Map<string, number>(habitLogs.map(l => [l.date, l.value]))

      // Group days by week (columns)
      const weeks: Date[][] = []
      for (let i = 0; i < days.length; i += 7) {
        weeks.push(days.slice(i, i + 7))
      }

      // Parse schedule
      let freq = 'daily'
      let schDays: number[] = []
      if (goal.habit_schedule && typeof goal.habit_schedule === 'object') {
        const hs = goal.habit_schedule as any
        freq = hs.frequency || 'daily'
        schDays = Array.isArray(hs.days) ? hs.days : []
      }

      const isScheduled = (d: Date) => {
        if (freq === 'weekly') {
          if (schDays.length === 0) return true
          return schDays.includes(d.getDay())
        }
        if (schDays.length === 0) return true
        return schDays.includes(d.getDay())
      }

      const handleCellClick = (dateStr: string, currentVal: number | undefined, isFrozen: boolean) => {
        if (isFrozen) { haptic('error'); return }
        haptic('light')
        if (currentVal === 1) {
          // Complete -> Explicit Fail
          addHabitLog.mutate({ goal_id: id, date: dateStr, value: 0 })
        } else if (currentVal === 0) {
          // Explicit Fail -> Reset
          deleteHabitLog.mutate({ goal_id: id, date: dateStr })
        } else {
          // Missed (past) or Pending (today) -> Complete
          addHabitLog.mutate({ goal_id: id, date: dateStr, value: 1 })
        }
      }

      return (
        <div className="bg-surface border border-border rounded-2xl p-4.5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold text-text-secondary uppercase tracking-wider flex items-center gap-2">
              <Flame size={12} className="text-warning fill-warning" /> {t('domains.goals.heatmapTitle')}
            </h3>
            <span className="text-xs font-semibold text-text-muted">{t('domains.goals.streakLabel', { count: goal.habit_streak ?? 0 })} 🔥</span>
          </div>

          <div className="overflow-x-auto pb-1 scrollbar-none flex justify-start">
            <div className="flex gap-2 flex-row">
              {/* Day Labels on left side */}
              <div aria-hidden="true" className="flex flex-col gap-2 text-xs text-text-secondary pr-2 justify-between py-1">
                {[0, 2, 4, 6].map(i => <span key={i}>{localizedWeekdayNames(locale, 'short')[i]}</span>)}
              </div>

              {/* Grid Columns (Weeks) */}
              <div className="flex gap-2">
                {weeks.map((week, wIdx) => (
                  <div key={wIdx} className="flex flex-col gap-2">
                    {week.map((day, dIdx) => {
                      const dateStr = format(day, 'yyyy-MM-dd')
                      const value = logsMap.get(dateStr)
                      const scheduled = isScheduled(day)
                      const isPast = dateStr < todayStr
                      const isToday = dateStr === todayStr
                      const isFuture = dateStr > todayStr
                      const isFrozen = isPast && value === undefined && differenceInCalendarDays(new Date(todayStr), new Date(dateStr)) > FREEZE_AFTER_DAYS

                      // A scheduled past day without a successful log is missed (failed)
                      const isComplete = value === 1
                      const isExplicitFail = value === 0
                      const isMissed = isPast && scheduled && value === undefined

                      return (
                        <button
                          key={dIdx}
                          type="button"
                          disabled={isFuture || !scheduled || isFrozen}
                          onClick={() => handleCellClick(dateStr, value, isFrozen)}
                          title={`${formatDate(day)}: ${t(
                            isFrozen ? 'domains.goals.heatmapFrozen' :
                            isComplete ? 'domains.goals.heatmapComplete' :
                            isExplicitFail ? 'domains.goals.heatmapSkipped' :
                            isMissed ? 'domains.goals.heatmapMissed' :
                            isToday ? 'domains.goals.heatmapPending' :
                            scheduled ? 'domains.goals.heatmapScheduled' : 'domains.goals.heatmapNotScheduled'
                          )}`}
                          aria-label={`${formatDate(day, { weekday: 'long', month: 'long', day: 'numeric' })}: ${t(
                            isFrozen ? 'domains.goals.heatmapFrozen' :
                            isComplete ? 'domains.goals.heatmapComplete' :
                            isExplicitFail ? 'domains.goals.heatmapSkipped' :
                            isMissed ? 'domains.goals.heatmapMissed' :
                            isToday ? 'domains.goals.heatmapPending' :
                            scheduled ? 'domains.goals.heatmapScheduled' : 'domains.goals.heatmapNotScheduled'
                          )}`}
                          className={clsx(
                            'w-3.5 h-3.5 rounded-[4px] border transition-all select-none flex items-center justify-center',
                            isFuture ? 'bg-transparent border-transparent cursor-default'
                            : !scheduled ? 'bg-transparent border-border/20 cursor-default'
                            : isFrozen ? 'bg-surface-2/60 border-border/30 cursor-not-allowed'
                            : isComplete ? 'bg-success border-success/40 shadow-[0_0_6px_rgba(34,197,94,0.25)] hover:opacity-80 active:scale-90 cursor-pointer'
                            : (isExplicitFail || isMissed) ? 'bg-danger/25 border-danger/50 text-danger hover:bg-danger/40 active:scale-90 cursor-pointer'
                            : isToday ? 'bg-surface-2 border-accent ring-1 ring-accent hover:border-success active:scale-90 cursor-pointer animate-pulse'
                            : 'bg-surface-2 border-border/80 hover:border-text-secondary active:scale-90 cursor-pointer'
                          )}
                        >
                          {isFrozen && <Lock size={7} className="text-text-muted" />}
                        </button>
                      )
                    })}
                  </div>
                ))}
              </div>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-4 text-xs text-text-muted justify-between pt-1">
            <span className="text-xs text-text-muted italic">{t('domains.goals.heatmapHint')}</span>
            <div className="flex items-center gap-3">
              <div className="flex items-center gap-1">
                <div className="w-3 h-3 rounded-[3px] bg-success border border-success/40" />
                <span>{t('domains.goals.legendChecked')}</span>
              </div>
              <div className="flex items-center gap-1">
                <div className="w-3 h-3 rounded-[3px] bg-danger/30 border border-danger/50" />
                <span>{t('domains.goals.legendMissed')}</span>
              </div>
              <div className="flex items-center gap-1">
                <div className="w-3 h-3 rounded-[3px] bg-surface-2 border border-accent" />
                <span>{t('common.today')}</span>
              </div>
              <div className="flex items-center gap-1">
                <div className="w-3 h-3 rounded-[3px] bg-surface-2 border border-border" />
                <span>{t('domains.goals.legendScheduled')}</span>
              </div>
            </div>
          </div>
        </div>
      )
    }

    if (goal.tracker_type === 'project') {
      // Milestone checklist timeline
      if (milestones.length === 0) {
        return (
          <div className="flex flex-col items-center justify-center p-8 bg-surface-2 border border-dashed border-border rounded-2xl text-text-muted text-xs">
            <MilestoneIcon size={30} className="opacity-40 mb-2" />
            <span>{t('domains.goals.noMilestonesChart')}</span>
          </div>
        )
      }

      // Timeline vertical line connecting checklist items
      return (
        <div className="bg-surface border border-border rounded-2xl p-4.5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold text-text-secondary uppercase tracking-wider">{t('domains.goals.milestonesTimeline')}</h3>
            <span className="text-xs font-semibold text-text-secondary">{t('domains.goals.milestonesCompleted', { done: completedMilestones, total: totalMilestones })}</span>
          </div>

          <div className="relative pl-6 space-y-6">
            {/* Connecting Vertical Line */}
            <div className="absolute left-[9px] top-1.5 bottom-1.5 w-[2px] bg-border" />

            {milestones.map((m) => {
              const checked = m.completed
              return (
                <div key={m.id} className="relative flex items-start gap-4 group">
                  {/* Timeline bullet node */}
                  <div className={clsx(
                    'absolute left-[-22px] top-1.5 w-4 h-4 rounded-full border-2 flex items-center justify-center transition-all bg-bg z-10',
                    checked ? 'border-success bg-success/15' : 'border-border'
                  )}>
                    {checked && <div className="w-1.5 h-1.5 rounded-full bg-success animate-in zoom-in duration-200" />}
                  </div>

                  <div className="flex-1 bg-surface-2/40 hover:bg-surface-2/80 border border-border/40 p-3 rounded-xl flex items-center justify-between gap-2 transition-all">
                    <div>
                      <h4 className={clsx(
                        'text-xs font-semibold text-text leading-tight',
                        checked && 'line-through text-text-muted'
                      )}>
                        {m.title}
                      </h4>
                      {m.due_date && (
                        <p className="text-xs text-text-secondary mt-1 flex items-center gap-1">
                          <Clock size={10} /> {t('domains.goals.dueDate', { date: formatDate(new Date(m.due_date + 'T12:00:00')) })}
                        </p>
                      )}
                    </div>
                    <div className="flex items-center gap-1 flex-shrink-0">
                      <button
                        aria-pressed={checked}
                        aria-label={t('domains.goals.toggleMilestone', { title: m.title })}
                        onClick={() => toggleMilestone.mutate({ id: m.id, completed: !m.completed })}
                        className={clsx(
                          'p-1 rounded-lg border text-xs font-bold transition-all',
                          checked ? 'bg-success/15 border-success/30 text-success' : 'border-border text-text-secondary hover:text-text'
                        )}
                      >
                        <Check size={14} />
                      </button>
                      <button
                        onClick={() => deleteMilestone.mutate(m.id)}
                        className="p-1 min-w-11 min-h-11 flex items-center justify-center rounded-lg border border-transparent hover:border-danger/20 text-text-muted hover:text-danger transition-all opacity-100 sm:opacity-0 sm:group-hover:opacity-100 focus-visible:opacity-100"
                        title={t('domains.goals.deleteMilestone')} aria-label={t('domains.goals.deleteMilestone')}
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      )
    }

    return null
  }

  if (goalLoading) {
    return (
      <div className="min-h-[50vh] flex items-center justify-center">
        <div className="w-8 h-8 border-2 border-accent/30 border-t-accent rounded-full animate-spin" />
      </div>
    )
  }

  if (!goal) {
    return (
      <div className="p-8 text-center bg-surface border border-border rounded-2xl space-y-4">
        <p className="text-text-secondary text-sm">{t('domains.goals.goalNotFound')}</p>
        <button
          onClick={() => navigate('/goals')}
          className="px-4 py-2 bg-accent text-bg font-medium rounded-xl text-xs"
        >
          {t('domains.goals.backToGoals')}
        </button>
      </div>
    )
  }

  const CatIcon = CATEGORY_ICONS[goal.category || ''] || TargetIcon
  const catColor = CATEGORY_COLORS[goal.category || ''] || 'text-text-secondary bg-surface-2 border-border'

  return (
    <div className="space-y-6 lg:max-w-4xl pb-12">
      {/* Back Header */}
      <div className="flex items-center justify-between">
        <button
          onClick={() => navigate('/goals')}
          className="flex items-center gap-2 text-xs text-text-secondary hover:text-text font-medium py-2 px-3 bg-surface border border-border rounded-xl transition-colors shadow-sm"
        >
          <ChevronLeft size={14} /> {t('domains.goals.backToGoals')}
        </button>
        <div className="flex gap-2">
          {!isEditing && (
            <>
              <button aria-label={t('common.edit')}
                onClick={startEditing}
                className="flex items-center gap-1 text-xs text-text-secondary hover:text-text bg-surface border border-border px-3 py-2 rounded-xl transition-colors shadow-sm"
              >
                <Edit2 size={13} /> {t('common.edit')}
              </button>
              <button aria-label={t('common.delete')}
                onClick={handleDelete}
                className="flex items-center gap-1 text-xs text-danger bg-danger/10 hover:bg-danger/20 border border-danger/20 px-3 py-2 rounded-xl transition-colors shadow-sm"
              >
                <Trash2 size={13} /> {t('common.delete')}
              </button>
            </>
          )}
        </div>
      </div>

      {/* Goal Header detail card */}
      {!isEditing ? (
        <div className="bg-surface border border-border rounded-2xl p-5 shadow-[var(--shadow-card)] space-y-3 relative overflow-hidden">
          <div className="absolute right-0 top-0 w-24 h-24 bg-accent/5 rounded-full blur-xl pointer-events-none" />

          <div className="flex flex-wrap gap-2 items-center">
            <span className={clsx(
              'flex items-center gap-1 text-xs font-bold px-3 py-0.5 rounded-full border uppercase tracking-wider',
              catColor
            )}>
              <CatIcon size={11} />
              {goal.category ? t(`goals.categories.${goal.category}`, goal.category) : t('domains.goals.general')}
            </span>
            <span className="text-xs font-bold text-text-secondary bg-surface-2 border border-border/80 px-3 py-0.5 rounded-full uppercase tracking-wider">
              {t('domains.goals.trackerBadge', { type: t(`domains.goals.type${goal.tracker_type[0].toUpperCase()}${goal.tracker_type.slice(1)}`) })}
            </span>
            {linkedProject && (
              <span className="text-xs font-bold text-accent bg-accent/10 border border-accent/20 px-3 py-0.5 rounded-full uppercase tracking-wider">
                {t('domains.goals.projectBadge', { name: linkedProject.name })}
              </span>
            )}
            <span className={clsx(
              'text-xs font-bold px-3 py-0.5 rounded-full border uppercase tracking-wider ml-auto',
              goal.state === 'active' ? 'bg-success/10 border-success/20 text-success'
              : goal.state === 'completed' ? 'bg-info/10 border-info/20 text-info'
              : 'bg-muted border-border text-text-muted'
            )}>
              {t(`domains.goals.state${goal.state[0].toUpperCase()}${goal.state.slice(1)}`, goal.state)}
            </span>
          </div>

          <h2 className="text-xl font-display text-text">{goal.name}</h2>

          <div className="grid grid-cols-2 md:grid-cols-4 gap-4 pt-3 border-t border-border/50 text-xs">
            <div>
              <p className="text-text-secondary opacity-60">{t('domains.goals.targetGoal')}</p>
              <p className="font-semibold mt-0.5 text-text">
                {formatNumber(goal.target ?? 0)} {goal.tracker_type !== 'habit' ? unitLabel : ''}
              </p>
            </div>
            {goal.tracker_type === 'habit' && (
              <div>
                <p className="text-text-secondary opacity-60">{t('domains.goals.currentStreak')}</p>
                <p className="font-semibold mt-0.5 text-text flex items-center gap-1">
                  {t('domains.goals.streakDays', { count: goal.habit_streak ?? 0 })} 🔥
                </p>
              </div>
            )}
            {(goal.tracker_type === 'target' || goal.tracker_type === 'average') && (
              <div>
                <p className="text-text-secondary opacity-60">
                  {t(goal.tracker_type === 'average' ? 'domains.goals.currentAverage' : 'domains.goals.totalProgress')}
                </p>
                <p className="font-semibold mt-0.5 text-text">
                  {formatNumber(goal.tracker_type === 'average' ? rollingAverage : progressSum)} {unitLabel}
                </p>
              </div>
            )}
            <div>
              <p className="text-text-secondary opacity-60">{t('domains.goals.startDate')}</p>
              <p className="font-semibold mt-0.5 text-text">{goal.start_date ? formatDate(new Date(goal.start_date + 'T12:00:00')) : t('domains.goals.noneSet')}</p>
            </div>
            <div>
              <p className="text-text-secondary opacity-60">{t('domains.goals.deadlineSmart')}</p>
              <p className="font-semibold mt-0.5 text-text">{goal.end_date ? formatDate(new Date(goal.end_date + 'T12:00:00')) : t('domains.goals.noneSet')}</p>
            </div>
          </div>
        </div>
      ) : (
        /* Editable mode card */
        <div className="bg-surface border border-accent/25 rounded-2xl p-5 shadow-md space-y-4">
          <h3 className="text-sm font-semibold text-text">{t('domains.goals.editingGoal')}</h3>

          <div className="space-y-4.5">
            <div>
              <label htmlFor={`${uid}-goal-name`} className="block text-xs font-bold text-text-secondary uppercase tracking-wider mb-1">{t('domains.goals.goalName')}</label>
              <input
                id={`${uid}-goal-name`}
                type="text"
                value={editName}
                onChange={e => setEditName(e.target.value)}
                className="w-full bg-surface-2 border border-border focus:border-accent rounded-xl px-3 py-2 text-sm text-text transition-colors"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor={`${uid}-tracker-type`} className="block text-xs font-bold text-text-secondary uppercase tracking-wider mb-1">{t('domains.goals.trackerType')}</label>
                <select
                  id={`${uid}-tracker-type`}
                  value={editTrackerType}
                  onChange={e => setEditTrackerType(e.target.value as any)}
                  className="w-full bg-surface-2 border border-border focus:border-accent rounded-xl px-3 py-2 text-sm text-text cursor-pointer"
                >
                  <option value="target">{t('domains.goals.typeTarget')}</option>
                  <option value="habit">{t('domains.goals.typeHabit')}</option>
                  <option value="average">{t('domains.goals.typeAverage')}</option>
                  <option value="project">{t('domains.goals.typeProject')}</option>
                </select>
              </div>
              <div>
                <label htmlFor={`${uid}-category`} className="block text-xs font-bold text-text-secondary uppercase tracking-wider mb-1">{t('domains.goals.category')}</label>
                <select
                  id={`${uid}-category`}
                  value={editCategory}
                  onChange={e => setEditCategory(e.target.value)}
                  className="w-full bg-surface-2 border border-border focus:border-accent rounded-xl px-3 py-2 text-sm text-text cursor-pointer"
                >
                  {Object.keys(CATEGORY_COLORS).map(catName => (
                    <option key={catName} value={catName}>{t(`goals.categories.${catName}`, catName)}</option>
                  ))}
                </select>
              </div>
            </div>

            {editTrackerType === 'habit' && (
              <div className="bg-surface-2 border border-border/80 rounded-xl p-3 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-text">{t('domains.goals.frequency')}</span>
                  <div className="flex border border-border rounded-lg overflow-hidden p-0.5 bg-surface">
                    {(['daily', 'weekly'] as const).map(f => (
                      <button
                        key={f}
                        type="button"
                        aria-pressed={editHabitFreq === f}
                        onClick={() => setEditHabitFreq(f)}
                        className={`px-3 py-1 text-xs font-semibold rounded-md transition-colors min-h-11 ${
                          editHabitFreq === f ? 'bg-surface-2 text-text' : 'text-text-muted hover:text-text'
                        }`}
                      >
                        {t(f === 'daily' ? 'domains.goals.freqDaily' : 'domains.goals.freqWeekly')}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <span className="block text-xs font-bold text-text-secondary uppercase tracking-wider mb-2">{t('domains.goals.scheduledDays')}</span>
                  <div className="flex justify-between">
                    {dayValues.map(value => {
                      const active = editHabitDays.includes(value)
                      return (
                        <button
                          key={value}
                          type="button"
                          aria-pressed={active}
                          aria-label={weekdayLabel(value, 'long')}
                          onClick={() => {
                            setEditHabitDays(prev =>
                              prev.includes(value) ? prev.filter(v => v !== value) : [...prev, value].sort()
                            )
                          }}
                          className={`w-11 h-11 rounded-full border text-xs font-bold flex items-center justify-center transition-all ${
                            active
                              ? 'bg-accent text-bg border-accent shadow-sm'
                              : 'border-border text-text-muted hover:text-text hover:border-text-secondary'
                          }`}
                        >
                          {weekdayLabel(value, 'narrow')}
                        </button>
                      )
                    })}
                  </div>
                </div>
              </div>
            )}

            {editTrackerType !== 'habit' && editTrackerType !== 'project' && (
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor={`${uid}-target-value`} className="block text-xs font-bold text-text-secondary uppercase tracking-wider mb-1">{t('domains.goals.targetValue')}</label>
                  <input
                    id={`${uid}-target-value`}
                    type="text"
                    inputMode="decimal"
                    value={editTarget}
                    onChange={e => setEditTarget(e.target.value)}
                    className="w-full bg-surface-2 border border-border focus:border-accent rounded-xl px-3 py-2 text-sm text-text"
                  />
                </div>
                <div>
                  <label htmlFor={`${uid}-measurement-unit`} className="block text-xs font-bold text-text-secondary uppercase tracking-wider mb-1">{t('domains.goals.measurementUnit')}</label>
                  <select
                    id={`${uid}-measurement-unit`}
                    value={editMeasurementType}
                    onChange={e => setEditMeasurementType(e.target.value as any)}
                    className="w-full bg-surface-2 border border-border focus:border-accent rounded-xl px-3 py-2 text-sm text-text cursor-pointer"
                  >
                    <option value="count">{t('domains.goals.unitCount')}</option>
                    <option value="currency">{t('domains.goals.unitCurrency', { currency })}</option>
                    <option value="time">{t('domains.goals.unitTime')}</option>
                    <option value="percentage">{t('domains.goals.unitPercentage')}</option>
                  </select>
                </div>
              </div>
            )}

            <div className="grid grid-cols-3 gap-3">
              <div>
                <label htmlFor={`${uid}-start-date`} className="block text-xs font-bold text-text-secondary uppercase tracking-wider mb-1">{t('domains.goals.startDate')}</label>
                <input
                  id={`${uid}-start-date`}
                  type="date"
                  value={editStartDate}
                  onChange={e => setEditStartDate(e.target.value)}
                  className="w-full bg-surface-2 border border-border focus:border-accent rounded-xl px-3 py-2 text-xs text-text"
                />
              </div>
              <div>
                <label htmlFor={`${uid}-deadline-date`} className="block text-xs font-bold text-text-secondary uppercase tracking-wider mb-1">{t('domains.goals.deadlineDate')}</label>
                <input
                  id={`${uid}-deadline-date`}
                  type="date"
                  value={editEndDate}
                  onChange={e => setEditEndDate(e.target.value)}
                  className="w-full bg-surface-2 border border-border focus:border-accent rounded-xl px-3 py-2 text-xs text-text"
                />
              </div>
              <div>
                <label htmlFor={`${uid}-state-status`} className="block text-xs font-bold text-text-secondary uppercase tracking-wider mb-1">{t('domains.goals.stateStatus')}</label>
                <select
                  id={`${uid}-state-status`}
                  value={editState}
                  onChange={e => setEditState(e.target.value as any)}
                  className="w-full bg-surface-2 border border-border focus:border-accent rounded-xl px-3 py-2 text-xs text-text cursor-pointer"
                >
                  <option value="active">{t('domains.goals.stateActive')}</option>
                  <option value="paused">{t('domains.goals.statePaused')}</option>
                  <option value="completed">{t('domains.goals.stateCompleted')}</option>
                  <option value="abandoned">{t('domains.goals.stateArchivedShort')}</option>
                </select>
              </div>
            </div>

            <div>
              <label htmlFor={`${uid}-link-project`} className="block text-xs font-bold text-text-secondary uppercase tracking-wider mb-1">{t('domains.goals.linkProjectOptional')}</label>
              <select
                id={`${uid}-link-project`}
                value={editProjectId}
                onChange={e => setEditProjectId(e.target.value)}
                className="w-full bg-surface-2 border border-border focus:border-accent rounded-xl px-3 py-2 text-xs text-text cursor-pointer"
              >
                <option value="">{t('domains.goals.noProject')}</option>
                {projects?.filter(p => !p.archived).map(p => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex gap-3 pt-2">
              <button
                type="button"
                onClick={() => { haptic('light'); handleSave() }}
                disabled={updateGoal.isPending}
                className="flex-1 bg-accent text-bg font-semibold rounded-xl py-2 hover:bg-accent-dim text-xs transition-colors shadow-sm"
              >
                <Save size={13} className="inline mr-1" /> {t('domains.goals.saveChanges')}
              </button>
              <button
                type="button"
                onClick={() => setIsEditing(false)}
                className="px-4 py-2 border border-border rounded-xl text-text-secondary hover:text-text hover:bg-surface-2 text-xs transition-colors"
              >
                {t('common.cancel')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Renders type-specific chart */}
      {renderChart()}

      {/* Interactive Logging Section (Target / Average) */}
      {(goal.tracker_type === 'target' || goal.tracker_type === 'average') && (
        <div className="bg-surface border border-border rounded-2xl p-5 shadow-[var(--shadow-card)] space-y-4">
          <h3 className="text-xs font-bold text-text-secondary uppercase tracking-wider">{t('domains.goals.logProgressEntry')}</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-3">
              <div>
                <label htmlFor={`${uid}-value-to-log`} className="block text-xs font-bold text-text-secondary uppercase tracking-wider mb-1">{t('domains.goals.valueToLog', { unit: unitLabel })}</label>
                <input
                  id={`${uid}-value-to-log`}
                  type="text"
                  inputMode="decimal"
                  value={logVal}
                  onChange={e => setLogVal(e.target.value)}
                  className="w-full bg-surface-2 border border-border focus:border-accent rounded-xl px-4 py-2 text-sm text-text"
                />
              </div>
              <div>
                <label htmlFor={`${uid}-optional-note`} className="block text-xs font-bold text-text-secondary uppercase tracking-wider mb-1">{t('domains.goals.optionalNote')}</label>
                <input
                  id={`${uid}-optional-note`}
                  type="text"
                  placeholder={t('domains.goals.logNotePlaceholder')}
                  value={logNote}
                  onChange={e => setLogNote(e.target.value)}
                  className="w-full bg-surface-2 border border-border focus:border-accent rounded-xl px-4 py-2 text-sm text-text"
                />
              </div>
              <div className="flex gap-2">
                <button
                  onClick={() => handleQuickLog('add')}
                  className="flex-1 bg-success/15 hover:bg-success/25 border border-success/30 text-success font-semibold py-2 rounded-xl text-xs transition-all duration-200"
                >
                  {t('domains.goals.addProgress')}
                </button>
                <button
                  onClick={() => handleQuickLog('subtract')}
                  className="flex-1 bg-danger/15 hover:bg-danger/25 border border-danger/30 text-danger font-semibold py-2 rounded-xl text-xs transition-all duration-200"
                >
                  {t('domains.goals.subtractProgress')}
                </button>
              </div>
            </div>

            <div className="p-4 bg-surface-2/40 border border-border/60 rounded-2xl flex flex-col justify-center text-xs text-text-muted space-y-2">
              <p className="font-semibold text-text-secondary">{t('domains.goals.tipsTitle')}</p>
              <p>{t('domains.goals.tip1')}</p>
              <p>{t('domains.goals.tip2')}</p>
              <p>{t('domains.goals.tip3')}</p>
            </div>
          </div>
        </div>
      )}

      {/* Interactive Milestone Config Section (Project only) */}
      {goal.tracker_type === 'project' && (
        <form onSubmit={handleAddMilestone} className="bg-surface border border-border rounded-2xl p-5 shadow-[var(--shadow-card)] space-y-4">
          <h3 className="text-xs font-bold text-text-secondary uppercase tracking-wider">{t('domains.goals.addMilestone')}</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label htmlFor={`${uid}-milestone-title`} className="block text-xs font-bold text-text-secondary uppercase tracking-wider mb-1">{t('domains.goals.milestoneTitle')}</label>
              <input
                id={`${uid}-milestone-title`}
                type="text"
                required
                placeholder={t('domains.goals.milestonePlaceholder')}
                value={newMilestoneTitle}
                onChange={e => setNewMilestoneTitle(e.target.value)}
                className="w-full bg-surface-2 border border-border focus:border-accent rounded-xl px-4 py-2 text-sm text-text"
              />
            </div>
            <div>
              <label htmlFor={`${uid}-milestone-due`} className="block text-xs font-bold text-text-secondary uppercase tracking-wider mb-1">{t('domains.goals.dueOptional')}</label>
              <input
                id={`${uid}-milestone-due`}
                type="date"
                value={newMilestoneDueDate}
                onChange={e => setNewMilestoneDueDate(e.target.value)}
                className="w-full bg-surface-2 border border-border focus:border-accent rounded-xl px-4 py-2 text-sm text-text"
              />
            </div>
          </div>
          <button aria-label={t('domains.goals.createMilestone')}
            type="submit"
            className="w-full bg-accent text-bg font-semibold py-2 rounded-xl text-xs hover:bg-accent-dim transition-colors"
          >
            {t('domains.goals.createMilestone')}
          </button>
        </form>
      )}

      {/* History Log List */}
      <div className="bg-surface border border-border rounded-2xl p-5 shadow-[var(--shadow-card)] space-y-4">
        <h3 className="text-xs font-bold text-text-secondary uppercase tracking-wider">{t('domains.goals.historicalLogs')}</h3>

        {/* Target/Average Log list */}
        {(goal.tracker_type === 'target' || goal.tracker_type === 'average') && (
          <div className="divide-y divide-border/60">
            {events.length === 0 ? (
              <p className="text-xs text-text-muted text-center py-6">{t('domains.goals.noEvents')}</p>
            ) : (
              events.map(e => (
                <div key={e.id} className="py-3 flex items-center justify-between text-xs gap-3">
                  <div className="space-y-0.5">
                    <p className="font-semibold text-text">
                      {t(e.event_type === 'add' ? 'domains.goals.addedValue' : 'domains.goals.subtractedValue', { value: formatNumber(e.value), unit: unitLabel })}
                    </p>
                    {e.note && <p className="text-text-muted italic">{e.note}</p>}
                  </div>
                  <div className="text-right text-xs text-text-secondary">
                    <p>{formatDate(parseISO(e.date))}</p>
                    <p className="opacity-60">{formatTime(parseISO(e.created_at))}</p>
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {/* Habit Logs list */}
        {goal.tracker_type === 'habit' && (
          <div className="divide-y divide-border/60 max-h-64 overflow-y-auto pr-1">
            {habitLogs.length === 0 ? (
              <p className="text-xs text-text-muted text-center py-6">{t('domains.goals.noHabitLogs')}</p>
            ) : (
              habitLogs.map(l => (
                <div key={l.id} className="py-3 flex items-center justify-between text-xs gap-3">
                  <div className="space-y-0.5">
                    <p className="font-semibold text-text">
                      {t(l.value === 1 ? 'domains.goals.checkedComplete' : 'domains.goals.checkedSkipped')}
                    </p>
                    {l.note && <p className="text-text-muted italic">{l.note}</p>}
                  </div>
                  <div className="text-right text-xs text-text-secondary flex-shrink-0">
                    <p>{formatDate(parseISO(l.date))}</p>
                    <p className="opacity-60">{formatTime(parseISO(l.created_at))}</p>
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {/* Milestones status list (Chronological complete list) */}
        {goal.tracker_type === 'project' && (
          <div className="divide-y divide-border/60">
            {milestones.length === 0 ? (
              <p className="text-xs text-text-muted text-center py-6">{t('domains.goals.noMilestones')}</p>
            ) : (
              milestones.map(m => (
                <div key={m.id} className="py-3 flex items-center justify-between text-xs gap-3">
                  <div className="space-y-0.5">
                    <p className={clsx(
                      'font-semibold text-text',
                      m.completed && 'line-through text-text-muted'
                    )}>
                      {m.title}
                    </p>
                    {m.due_date && <p className="text-xs text-text-secondary">{t('domains.goals.dueDate', { date: formatDate(new Date(m.due_date + 'T12:00:00')) })}</p>}
                  </div>
                  <div className="text-right text-xs text-text-secondary">
                    <p className={m.completed ? 'text-success font-semibold' : 'text-text-muted'}>
                      {t(m.completed ? 'domains.goals.completedMark' : 'domains.goals.pending')}
                    </p>
                  </div>
                </div>
              ))
            )}
          </div>
        )}
      </div>
      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title={t('domains.goals.deleteGoalQ')}
        description={t('domains.goals.deleteGoalBody', { name: goal.name })}
        confirmLabel={t('common.delete')}
        cancelLabel={t('common.cancel')}
        danger
        onConfirm={() => { deleteGoal.mutate(id); navigate('/goals') }}
      />
    </div>
  )
}
