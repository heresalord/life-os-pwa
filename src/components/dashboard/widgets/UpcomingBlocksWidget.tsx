import { useNavigate } from 'react-router-dom'
import { Clock, Zap, CalendarDays } from 'lucide-react'
import { useAgendaQuery } from '../../../hooks/useAgendaQuery'
import { useTasksQuery } from '../../../hooks/useTasksQuery'
import { useAppStore } from '../../../store/useAppStore'
import { useTranslation } from '../../../i18n'

interface CombinedItem {
  id: string
  type: 'block' | 'task'
  title: string
  startTime: string
  endTime: string | null
}

function timeToMinutes(t: string) {
  if (!t) return 0
  const [h, m] = t.split(':').map(Number)
  return h * 60 + (m || 0)
}

export function UpcomingBlocksWidget() {
  const { t, formatTime } = useTranslation()
  const formatClock = (clock: string) => {
    const [h, m] = clock.split(':').map(Number)
    const date = new Date()
    date.setHours(h || 0, m || 0, 0, 0)
    return formatTime(date)
  }
  const navigate = useNavigate()
  const { selectedDate } = useAppStore()
  const { data: blocks = [], isLoading: loadingBlocks } = useAgendaQuery(selectedDate)
  const { data: tasks  = [], isLoading: loadingTasks  } = useTasksQuery(selectedDate)

  const isLoading = loadingBlocks || loadingTasks

  const scheduledTasks: CombinedItem[] = tasks
    .filter(t => t.time_block_start && !t.completed && !t.skipped)
    .map(t => ({
      id:        t.id,
      type:      'task',
      title:     t.title,
      startTime: t.time_block_start!,
      endTime:   t.time_block_end,
    }))

  const agendaItems: CombinedItem[] = blocks.map(b => ({
    id:        b.id,
    type:      'block',
    title:     b.description,
    startTime: b.start_time,
    endTime:   b.end_time,
  }))

  const combined: CombinedItem[] = [...scheduledTasks, ...agendaItems].sort(
    (a, b) => a.startTime.localeCompare(b.startTime)
  )

  const now            = new Date()
  const currentMinutes = now.getHours() * 60 + now.getMinutes()

  const upcoming = combined
    .filter(item => timeToMinutes(item.endTime ?? item.startTime) >= currentMinutes)
    .slice(0, 3)

  return (
    <div
      onClick={() => navigate('/tasks')}
      className="bg-surface border border-border rounded-[20px] p-4 flex flex-col h-full cursor-pointer hover:border-accent/40 hover:shadow-sm transition-all group"
    >
      {/* Header */}
      <div className="flex items-center justify-between mb-3 flex-shrink-0">
        <div className="flex items-center gap-2">
          <Clock size={15} className="text-accent group-hover:scale-110 transition-transform" />
          <span className="font-semibold text-text uppercase tracking-wider text-xs">{t('daily.agenda.upcoming')}</span>
        </div>
        <span className="text-xs text-text-muted">{t('common.today')}</span>
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto space-y-2">
        {isLoading ? (
          <div className="flex items-center justify-center h-full py-4">
            <div className="w-5 h-5 border-2 border-accent/20 border-t-accent rounded-full animate-spin" />
          </div>
        ) : upcoming.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full py-4 text-center text-text-muted">
            <p className="text-xs italic">{t('daily.agenda.clear_today')}</p>
            <p className="text-xs opacity-75 mt-0.5">{t('daily.agenda.view_timeline')}</p>
          </div>
        ) : (
          <div className="space-y-2">
            {upcoming.map(item => (
              <div
                key={item.id}
                className="flex items-center gap-3 p-2 bg-surface-2/60 border border-border/40 hover:bg-surface-2 rounded-xl transition-colors group/item"
              >
                <div className="text-xs font-bold text-accent bg-accent/10 border border-accent/15 px-2 py-1 rounded-lg flex-shrink-0 text-center min-w-[76px] whitespace-nowrap">
                  {formatClock(item.startTime)}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-xs text-text-secondary font-medium truncate group-hover/item:text-text transition-colors">
                    {item.title}
                  </p>
                  <p className="text-xs text-text-muted flex items-center gap-1 mt-0.5">
                    {item.type === 'task' ? (
                      <>
                        <Zap size={10} className="text-warning flex-shrink-0" />
                        <span>{t('daily.agenda.scheduled_task')}</span>
                      </>
                    ) : (
                      <>
                        <CalendarDays size={10} className="text-accent flex-shrink-0" />
                        <span>{t('daily.agenda.block')}</span>
                      </>
                    )}
                    {item.endTime && ` · ${t('daily.agenda.ends_at', { time: formatClock(item.endTime) })}`}
                  </p>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
