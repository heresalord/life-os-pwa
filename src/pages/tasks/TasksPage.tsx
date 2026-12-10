import { useState, useEffect } from 'react'
import { useSearchParams } from 'react-router-dom'
import { List, Calendar, Clock } from 'lucide-react'
import { ListTab } from './components/ListTab'
import { CalendarTab } from './components/CalendarTab'
import { TimeBlocksTab } from './components/TimeBlocksTab'
import { AddTaskModal } from '../../components/tasks/AddTaskModal'
import { useTasksQuery } from '../../hooks/useTasksQuery'
import { useAppStore } from '../../store/useAppStore'
import { useContextualAdd } from '../../hooks/useContextualAdd'
import { useTranslation } from '../../i18n'
import clsx from 'clsx'

import { RadialGauge } from '../../components/ui/RadialGauge'

type View = 'list' | 'calendar' | 'timeblocks'

const VIEWS = [
  { id: 'list'       as View, labelKey: 'tasks.list',       defaultLabel: 'List',        icon: List       },
  { id: 'calendar'   as View, labelKey: 'tasks.calendar',   defaultLabel: 'Calendar',    icon: Calendar   },
  { id: 'timeblocks' as View, labelKey: 'tasks.timeblocks', defaultLabel: 'Time Blocks', icon: Clock      },
] as const

export function TasksPage() {
  const { t, formatNumber, formatPercent } = useTranslation()
  const [view, setView] = useState<View>('list')
  const [searchParams, setSearchParams] = useSearchParams()
  const { setSelectedDate, selectedDate } = useAppStore()
  const [addOpen, setAddOpen] = useState(false)
  const highlight = searchParams.get('highlight')

  // Opens only when the contextual add button is actively tapped while on this page
  useContextualAdd(() => setAddOpen(true))

  // Completion ratio
  const { data: tasks = [] } = useTasksQuery(selectedDate)
  const completedCount = tasks.filter(t => t.completed).length
  const totalCount = tasks.length
  const pct = totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0

  // Deep link from search: jump to the task's date and switch to list view
  useEffect(() => {
    const date = searchParams.get('date')
    if (date) {
      setSelectedDate(date)
      setView('list')
      const next = new URLSearchParams(searchParams)
      next.delete('date')
      setSearchParams(next, { replace: true })
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <div className="space-y-3 lg:max-w-5xl">
      <header className="flex items-center justify-between">
        <div>
          <h1 className="font-display text-2xl leading-tight font-bold text-text tracking-tight">
            {t('tasks.title', 'Tasks')}
          </h1>
          {totalCount > 0 && (
            <p className="text-xs text-text-muted mt-0.5">
              {t('core.tasks.done_today', { done: formatNumber(completedCount), total: formatNumber(totalCount) })}
            </p>
          )}
        </div>
        <div className="flex items-center gap-2">
          {totalCount > 0 && (
            <RadialGauge
              pct={pct}
              size={48}
              strokeWidth={4}
              variant={pct === 100 ? 'success' : 'accent'}
              label={formatPercent(pct / 100)}
            />
          )}
        </div>
      </header>

      {/* View switcher */}
      <div role="group" aria-label={t('core.tasks.view_label')} className="grid grid-cols-3 gap-1 p-1 bg-surface-2 border border-border rounded-[18px]">
        {VIEWS.map(v => {
          const Icon = v.icon
          const isActive = view === v.id
          return (
            <button
              key={v.id}
              type="button"
              aria-pressed={isActive}
              aria-label={t(v.labelKey, v.defaultLabel)}
              onClick={() => setView(v.id)}
              className={clsx(
                'flex items-center justify-center gap-1.5 h-10 px-1 rounded-[14px] transition-all duration-200 font-medium w-full text-[13px] focus-visible:outline-2 focus-visible:outline-accent',
                isActive
                  ? 'bg-surface text-text shadow-sm'
                  : 'text-text-muted hover:text-text-secondary'
              )}
            >
              <Icon size={15} strokeWidth={isActive ? 2.5 : 1.75} />
              <span className="truncate whitespace-nowrap">
                {t(v.labelKey, v.defaultLabel)}
              </span>
            </button>
          )
        })}
      </div>

      {/* Active view */}
      <div className="min-h-[50vh] animate-in fade-in duration-200">
        {view === 'list'       && <ListTab highlightId={highlight} />}
        {view === 'calendar'   && <CalendarTab />}
        {view === 'timeblocks' && <TimeBlocksTab />}
      </div>

      {/* Add Task modal — opened via the header's contextual "+" action */}
      <AddTaskModal date={selectedDate} open={addOpen} onOpenChange={setAddOpen} />
    </div>
  )
}
