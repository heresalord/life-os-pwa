import { useMemo, useState } from 'react'
import { useAgendaQuery } from '../../hooks/useAgendaQuery'
import { useAgendaMutations } from '../../hooks/useAgendaMutations'
import { useTasksQuery } from '../../hooks/useTasksQuery'
import { useTaskMutations } from '../../hooks/useTaskMutations'
import { useAppStore } from '../../store/useAppStore'
import { useContextualAdd } from '../../hooks/useContextualAdd'
import { useNowMinutes } from '../../hooks/useNowMinutes'
import { AgendaBlock } from '../../components/agenda/AgendaBlock'
import { AgendaTaskBlock } from '../../components/agenda/AgendaTaskBlock'
import { AddBlockModal } from '../../components/agenda/AddBlockModal'
import { EmptyState } from '../../components/EmptyState'
import { CalendarDays, Clock, Play } from 'lucide-react'
import type { AgendaBlock as AgendaBlockType, Task } from '../../types/models'
import { PageSkeleton } from '../../components/Skeleton'
import clsx from 'clsx'
import { useTranslation } from '../../i18n'
import { ConfirmDialog } from '../../components/ConfirmDialog'


type UnifiedScheduledItem =
  | { type: 'block'; id: string; time: string; item: AgendaBlockType }
  | { type: 'task'; id: string; time: string; item: Task }

function toMins(t: string) {
  const [h, m] = t.split(':').map(Number)
  return h * 60 + m
}

export function AgendaPage() {
  const { t } = useTranslation()
  const { selectedDate } = useAppStore()
  const [pendingDelete, setPendingDelete] = useState<{ kind: 'block' | 'task'; id: string } | null>(null)
  const [addOpen, setAddOpen] = useState(false)
  const nowMins = useNowMinutes()

  useContextualAdd(() => setAddOpen(true))

  // Queries
  const { data: blocks = [], isLoading: blocksLoading } = useAgendaQuery(selectedDate)
  const { data: tasks = [], isLoading: tasksLoading } = useTasksQuery(selectedDate)

  // Mutations
  const { deleteBlock } = useAgendaMutations(selectedDate)
  const { deleteTask } = useTaskMutations(selectedDate)

  // Filter and merge items
  const allDayBlocks = useMemo(() => blocks.filter(b => b.all_day), [blocks])
  const allDayTasks = useMemo(() => tasks.filter(t => !t.time_block_start), [tasks])

  const scheduledItems = useMemo(() => {
    const items: UnifiedScheduledItem[] = []

    blocks.forEach(b => {
      if (!b.all_day && b.start_time) {
        items.push({ type: 'block', id: b.id, time: b.start_time, item: b })
      }
    })

    tasks.forEach(t => {
      if (t.time_block_start) {
        items.push({ type: 'task', id: t.id, time: t.time_block_start, item: t })
      }
    })

    // Sort chronologically by start time
    return items.sort((a, b) => a.time.localeCompare(b.time))
  }, [blocks, tasks])

  const handleDeleteBlock = (id: string) => setPendingDelete({ kind: 'block', id })
  const handleDeleteTask = (id: string) => setPendingDelete({ kind: 'task', id })

  const isItemActive = (item: UnifiedScheduledItem) => {
    if (item.type === 'block') {
      const start = toMins(item.item.start_time)
      const end = toMins(item.item.end_time)
      return nowMins >= start && nowMins < end
    } else {
      const start = toMins(item.item.time_block_start!)
      const end = item.item.time_block_end ? toMins(item.item.time_block_end) : start + 30
      return !item.item.completed && nowMins >= start && nowMins < end
    }
  }

  const isLoading = blocksLoading || tasksLoading
  const totalItemsCount = allDayBlocks.length + allDayTasks.length + scheduledItems.length

  return (
    <div className="space-y-6 lg:max-w-3xl pb-10">
      <header className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-display text-text font-bold">{t('core.agenda.title')}</h1>
          <p className="text-xs text-text-muted mt-0.5">{t('core.agenda.subtitle')}</p>
        </div>
      </header>

      <AddBlockModal date={selectedDate} open={addOpen} onOpenChange={setAddOpen} />

      {isLoading ? (
        <PageSkeleton />
      ) : totalItemsCount === 0 ? (
        <EmptyState
          icon={<CalendarDays size={40} />}
          title={t('core.agenda.empty_title')}
          message={t('core.agenda.empty_hint')}
        />
      ) : (
        <div className="space-y-6">
          {/* All Day Section */}
          {(allDayBlocks.length > 0 || allDayTasks.length > 0) && (
            <div className="space-y-3">
              <h3 className="text-xs font-bold text-text-secondary uppercase tracking-wider flex items-center gap-2 border-b border-border/40 pb-2">
                <Clock size={13} className="text-accent" /> {t('core.agenda.all_day_schedule')}
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {allDayBlocks.map(b => (
                  <AgendaBlock
                    key={b.id}
                    block={b}
                    onDelete={handleDeleteBlock}
                  />
                ))}
                {allDayTasks.map(t => (
                  <AgendaTaskBlock
                    key={t.id}
                    task={t}
                    onDelete={handleDeleteTask}
                  />
                ))}
              </div>
            </div>
          )}

          {/* Timeline Section */}
          {scheduledItems.length > 0 && (
            <div className="space-y-4">
              <h3 className="text-xs font-bold text-text-secondary uppercase tracking-wider flex items-center gap-2 border-b border-border/40 pb-2">
                <Play size={12} className="text-accent fill-accent/20" /> {t('core.agenda.timeline')}
              </h3>

              <div className="relative pl-6 space-y-4">
                {/* Vertical connecting line */}
                <div className="absolute left-[9px] top-2.5 bottom-2.5 w-[2px] bg-border" />

                {scheduledItems.map(item => {
                  const active = isItemActive(item)
                  return (
                    <div key={item.id} className="relative flex items-stretch gap-4 group">
                      {/* Timeline Node dot */}
                      <div className={clsx(
                        'absolute left-[-22px] top-4 w-4 h-4 rounded-full border-2 bg-bg z-10 flex items-center justify-center transition-all',
                        active
                          ? 'border-accent bg-accent/15 scale-110 shadow-sm shadow-accent/20'
                          : 'border-border'
                      )}>
                        {active && (
                          <div className="w-1.5 h-1.5 rounded-full bg-accent animate-pulse" />
                        )}
                      </div>

                      <div className="flex-1 min-w-0">
                        {item.type === 'block' ? (
                          <AgendaBlock
                            block={item.item as AgendaBlockType}
                            onDelete={handleDeleteBlock}
                          />
                        ) : (
                          <AgendaTaskBlock
                            task={item.item}
                            onDelete={handleDeleteTask}
                          />
                        )}
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
          )}
        </div>
      )}
      <ConfirmDialog
        open={!!pendingDelete}
        title={pendingDelete?.kind === 'task' ? t('core.agenda.delete_task_confirm') : t('core.agenda.delete_block_confirm')}
        confirmLabel={t('common.delete')}
        cancelLabel={t('common.cancel')}
        danger
        onConfirm={() => {
          if (!pendingDelete) return
          if (pendingDelete.kind === 'task') deleteTask.mutate(pendingDelete.id)
          else deleteBlock.mutate(pendingDelete.id)
          setPendingDelete(null)
        }}
        onCancel={() => setPendingDelete(null)}
      />
    </div>
  )
}
