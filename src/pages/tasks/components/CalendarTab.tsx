import { format, startOfMonth, endOfMonth, eachDayOfInterval, isSameMonth, startOfWeek, endOfWeek, isSameDay } from 'date-fns'
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useAuth } from '../../../hooks/useAuth'
import { useAppStore } from '../../../store/useAppStore'
import { useTaskMutations } from '../../../hooks/useTaskMutations'
import { AddTaskModal } from '../../../components/tasks/AddTaskModal'
import { table, throwIfError } from '../../../lib/online'
import { getUserLocalDate } from '../../../lib/dateUtils'
import { ChevronLeft, ChevronRight, Check, X, Trash2 } from 'lucide-react'
import type { Task } from '../../../types/models'
import clsx from 'clsx'
import { useTranslation, localizedWeekdayNames, firstDayOfWeek } from '../../../i18n'

const PRIORITY_COLOR: Record<number, string> = {
  1: 'bg-danger', 2: 'bg-warning', 3: 'bg-info', 4: 'bg-border',
}

function useMonthTasks(year: number, month: number) {
  const { user } = useAuth()
  const from = format(new Date(year, month, 1), 'yyyy-MM-dd')
  const to   = format(new Date(year, month + 1, 0), 'yyyy-MM-dd')

  return useQuery({
    queryKey: ['tasks', 'calendar', year, month, user?.id],
    enabled: !!user,
    staleTime: 30_000,
    queryFn: async () => {
      const { data, error } = await table('tasks')
        .select('*')
        .eq('user_id', user!.id)
        .is('deleted_at', null)
        .or(`date.gte.${from},due_date.gte.${from}`)
        .or(`date.lte.${to},due_date.lte.${to}`)
        .order('created_at')
      throwIfError(error)
      return (data ?? []) as Task[]
    },
  })
}

export function CalendarTab() {
  const { t, locale, formatDate } = useTranslation()
  const { timezone } = useAppStore()
  const todayStr  = getUserLocalDate(timezone)
  const todayDate = new Date(todayStr + 'T12:00:00')

  const [cursor, setCursor]     = useState(new Date(todayDate.getFullYear(), todayDate.getMonth(), 1))
  const [selected, setSelected] = useState<Date>(todayDate)

  const { data: tasks = [] } = useMonthTasks(cursor.getFullYear(), cursor.getMonth())
  const selectedDateStr = format(selected, 'yyyy-MM-dd')
  const { updateTask, deleteTask } = useTaskMutations(selectedDateStr)

  const monthStart = startOfMonth(cursor)
  const monthEnd   = endOfMonth(cursor)
  const weekStartsOn = firstDayOfWeek(locale) as 0 | 1
  const days       = eachDayOfInterval({ start: startOfWeek(monthStart, { weekStartsOn }), end: endOfWeek(monthEnd, { weekStartsOn }) })

  const tasksForDay = (day: Date) => {
    const ds = format(day, 'yyyy-MM-dd')
    return tasks.filter(t => t.date === ds || t.due_date === ds)
  }

  const selectedTasks = tasksForDay(selected)

  return (
    <div className="animate-in fade-in duration-200 lg:grid lg:grid-cols-[1fr_320px] lg:gap-6 lg:items-start">

      {/* Calendar grid */}
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold text-text capitalize">{formatDate(cursor, { month: 'long', year: 'numeric' })}</h2>
          <div className="flex gap-1">
            <button type="button" aria-label={t('core.tasks.prev_month')} onClick={() => setCursor(new Date(cursor.getFullYear(), cursor.getMonth() - 1, 1))}
              className="p-2 min-h-11 min-w-11 flex items-center justify-center text-text-muted hover:text-text hover:bg-surface-2 rounded-lg transition-colors focus-visible:outline-2 focus-visible:outline-accent">
              <ChevronLeft size={18} />
            </button>
            <button
              onClick={() => { setCursor(new Date(todayDate.getFullYear(), todayDate.getMonth(), 1)); setSelected(todayDate) }}
              className="px-3 py-1 min-h-11 text-xs text-text-muted hover:text-text bg-surface-2 rounded-lg border border-border transition-colors focus-visible:outline-2 focus-visible:outline-accent">
              {t('common.today')}
            </button>
            <button type="button" aria-label={t('core.tasks.next_month')} onClick={() => setCursor(new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1))}
              className="p-2 min-h-11 min-w-11 flex items-center justify-center text-text-muted hover:text-text hover:bg-surface-2 rounded-lg transition-colors focus-visible:outline-2 focus-visible:outline-accent">
              <ChevronRight size={18} />
            </button>
          </div>
        </div>

        {/* Day labels */}
        <div className="grid grid-cols-7 gap-1">
          {localizedWeekdayNames(locale, 'short').map(d => (
            <div key={d} className="text-center text-xs text-text-muted font-medium py-1 uppercase tracking-wider">{d}</div>
          ))}
        </div>

        {/* Day cells */}
        <div className="grid grid-cols-7 gap-1">
          {days.map(day => {
            const ds         = format(day, 'yyyy-MM-dd')
            const dayTasks   = tasksForDay(day)
            const isCurrent  = isSameMonth(day, cursor)
            const isSelected = isSameDay(day, selected)
            const isTodayDay = ds === todayStr

            return (
              <button key={ds} type="button" onClick={() => setSelected(day)}
                aria-pressed={isSelected}
                aria-current={isTodayDay ? 'date' : undefined}
                aria-label={t('core.tasks.day_label', { date: formatDate(day, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }), count: dayTasks.length })}
                className={clsx(
                  'relative flex flex-col items-center py-2 rounded-xl transition-all min-h-[52px]',
                  isSelected ? 'bg-accent text-bg' : isTodayDay ? 'bg-accent/15 text-accent' : 'hover:bg-surface-2',
                  !isCurrent && 'opacity-30'
                )}>
                <span className={clsx('text-sm font-medium', isSelected ? 'text-bg' : isTodayDay ? 'text-accent' : 'text-text')}>
                  {format(day, 'd')}
                </span>
                {dayTasks.length > 0 && (
                  <div className="flex gap-1 mt-1 flex-wrap justify-center max-w-[32px]">
                    {dayTasks.slice(0, 4).map(t => (
                      <div key={t.id}
                        className={clsx('w-1.5 h-1.5 rounded-full',
                          isSelected ? 'bg-bg/60' : (PRIORITY_COLOR[t.priority ?? 4] ?? 'bg-accent/60')
                        )} />
                    ))}
                    {dayTasks.length > 4 && (
                      <span className={clsx('text-xs', isSelected ? 'text-bg/70' : 'text-text-muted')}>+{dayTasks.length - 4}</span>
                    )}
                  </div>
                )}
              </button>
            )
          })}
        </div>
      </div>

      {/* Selected day panel */}
      <div className="mt-6 lg:mt-0 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-text">
            {isSameDay(selected, todayDate) ? t('common.today') : formatDate(selected, { weekday: 'long', day: 'numeric', month: 'short' })}
          </h3>
          <span className="text-xs text-text-muted">{t('core.tasks.count', { count: selectedTasks.length })}</span>
        </div>

        <AddTaskModal date={selectedDateStr} />

        {selectedTasks.length === 0 ? (
          <p className="text-xs text-text-muted text-center py-6">{t('core.tasks.no_tasks_day')}</p>
        ) : (
          <div className="space-y-2">
            {selectedTasks.map(task => (
              <div key={task.id} className={clsx('flex items-center gap-2 p-3 bg-surface border border-border rounded-xl group', task.completed && 'opacity-60')}>
                <button
                  type="button"
                  aria-pressed={task.completed}
                  aria-label={task.completed ? t('core.tasks.uncomplete_named', { title: task.title }) : t('core.tasks.complete_named', { title: task.title })}
                  onClick={() => updateTask.mutate({ id: task.id, updates: { completed: !task.completed, completed_at: !task.completed ? new Date().toISOString() : null } })}
                  className={clsx('w-5 h-5 rounded flex items-center justify-center border flex-shrink-0 transition-all',
                    task.completed ? 'bg-success border-success text-bg' : 'border-border hover:border-text-muted text-transparent hover:text-text-muted')}>
                  <Check size={13} strokeWidth={3} />
                </button>
                <span className={clsx('text-sm flex-1 min-w-0 truncate', task.completed ? 'line-through text-text-muted' : 'text-text')}>
                  {task.title}
                </span>
                {task.priority && <div aria-hidden="true" className={clsx('w-2 h-2 rounded-full flex-shrink-0', PRIORITY_COLOR[task.priority] ?? 'bg-border')} />}
                <button
                  onClick={() => updateTask.mutate({ id: task.id, updates: { skipped: true, skipped_at: new Date().toISOString() } })}
                  aria-label={t('core.tasks.skip_named', { title: task.title })} title={t('core.tasks.skip')}
                  className="text-text-muted hover:text-warning p-2 min-h-11 min-w-11 flex items-center justify-center opacity-70 md:opacity-0 md:group-hover:opacity-100 focus-visible:opacity-100 transition-all focus-visible:outline-2 focus-visible:outline-accent">
                  <X size={14} />
                </button>
                <button
                  onClick={() => deleteTask.mutate(task.id)}
                  aria-label={t('core.common.delete_named', { name: task.title })} title={t('common.delete')}
                  className="text-text-muted hover:text-danger p-2 min-h-11 min-w-11 flex items-center justify-center opacity-70 md:opacity-0 md:group-hover:opacity-100 focus-visible:opacity-100 transition-all focus-visible:outline-2 focus-visible:outline-accent">
                  <Trash2 size={14} />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
