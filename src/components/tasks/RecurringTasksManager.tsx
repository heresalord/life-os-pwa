import { useState } from 'react'
import { Plus, Trash2, Repeat, X, Check } from 'lucide-react'
import * as Dialog from '@radix-ui/react-dialog'
import type { RecurringTask } from '../../types/models'
import { insertRow, selectRows, softDeleteRow, updateRow } from '../../lib/online'
import { useAuth } from '../../hooks/useAuth'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import clsx from 'clsx'
import { useTranslation, firstDayOfWeek, type Translate } from '../../i18n'

type RepeatType = RecurringTask['repeat']

const REPEAT_OPTIONS: { value: RepeatType; labelKey: string }[] = [
  { value: 'daily',            labelKey: 'core.recurrence.every_day'        },
  { value: 'weekdays',         labelKey: 'core.recurrence.weekdays'         },
  { value: 'weekends',         labelKey: 'core.recurrence.weekends'         },
  { value: 'weekly',           labelKey: 'core.recurrence.weekly_pick'      },
  { value: 'monthly',          labelKey: 'core.recurrence.monthly_by_date'  },
  { value: 'monthly_ordinal',  labelKey: 'core.recurrence.monthly_by_day'   },
]

const ORDINALS: { value: number; labelKey: string }[] = [
  { value:  1, labelKey: 'core.recurrence.ordinal_first'  },
  { value:  2, labelKey: 'core.recurrence.ordinal_second' },
  { value:  3, labelKey: 'core.recurrence.ordinal_third'  },
  { value:  4, labelKey: 'core.recurrence.ordinal_fourth' },
  { value: -1, labelKey: 'core.recurrence.ordinal_last'   },
]

type WeekdayFormatter = (value: Date, options?: Intl.DateTimeFormatOptions) => string
/** 2024-01-07 was a Sunday, matching JS day indexes (0 = Sunday). */
const weekdayName = (formatDate: WeekdayFormatter, dayIndex: number, style: 'short' | 'long' = 'short') =>
  formatDate(new Date(2024, 0, 7 + dayIndex), { weekday: style, timeZone: 'UTC' })

function repeatLabel(
  task: RecurringTask,
  t: Translate,
  formatDate: WeekdayFormatter,
  formatList: (values: readonly string[]) => string,
): string {
  switch (task.repeat) {
    case 'daily':    return t('core.recurrence.every_day')
    case 'weekdays': return t('core.recurrence.mon_fri')
    case 'weekends': return t('core.recurrence.sat_sun')
    case 'weekly': {
      const days = task.days?.length
        ? task.days
        : task.day_of_week !== undefined ? [task.day_of_week] : []
      return days.length ? formatList(days.map(d => weekdayName(formatDate, d))) : t('core.recurrence.weekly')
    }
    case 'monthly':
      return task.day_of_month === -1
        ? t('core.recurrence.last_day_month')
        : t('core.recurrence.day_of_month_label', { day: task.day_of_month ?? '?' })
    case 'monthly_ordinal': {
      const ordKey = ORDINALS.find(o => o.value === task.ordinal)?.labelKey
      return t('core.recurrence.ordinal_weekday_month', {
        ordinal: ordKey ? t(ordKey) : '',
        weekday: task.weekday !== undefined ? weekdayName(formatDate, task.weekday, 'long') : '',
      })
    }
    default: return task.repeat
  }
}

export function RecurringTasksManager() {
  const { t, locale, formatDate, formatList } = useTranslation()
  const dayOrder = firstDayOfWeek(locale) === 1 ? [1, 2, 3, 4, 5, 6, 0] : [0, 1, 2, 3, 4, 5, 6]
  const { user }  = useAuth()
  const qc        = useQueryClient()
  const [open, setOpen] = useState(false)

  // Form state
  const [title,        setTitle]        = useState('')
  const [priority,     setPriority]     = useState<number | null>(null)
  const [repeat,       setRepeat]       = useState<RepeatType>('daily')
  const [weeklyDays,   setWeeklyDays]   = useState<number[]>([1]) // Mon
  const [dayOfMonth,   setDayOfMonth]   = useState(1)
  const [ordinal,      setOrdinal]      = useState(1)
  const [weekday,      setWeekday]      = useState(1) // Mon

  const { data: templates = [] } = useQuery({
    queryKey: ['recurring_tasks', user?.id],
    enabled: !!user,
    queryFn: async () => selectRows<RecurringTask>('recurring_tasks', user!.id),
  })

  const resetForm = () => {
    setTitle('')
    setPriority(null)
    setRepeat('daily')
    setWeeklyDays([1])
    setDayOfMonth(1)
    setOrdinal(1)
    setWeekday(1)
  }

  const add = useMutation({
    mutationFn: async () => {
      if (!user || !title.trim()) return
      const now = new Date().toISOString()
      const t: RecurringTask & { updated_at?: string } = {
        id: crypto.randomUUID(),
        user_id: user.id,
        title: title.trim(),
        priority,
        repeat,
        days: repeat === 'weekly' ? weeklyDays : undefined,
        day_of_month: repeat === 'monthly' ? dayOfMonth : undefined,
        ordinal: repeat === 'monthly_ordinal' ? ordinal : undefined,
        weekday: repeat === 'monthly_ordinal' ? weekday : undefined,
        active: true,
        created_at: now,
        updated_at: now,
      }
      await insertRow('recurring_tasks', { ...t, deleted_at: null })
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['recurring_tasks', user?.id] })
      resetForm()
      setOpen(false)
    },
  })

  const remove = useMutation({
    mutationFn: async (id: string) => {
      await softDeleteRow('recurring_tasks', id)
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['recurring_tasks', user?.id] }),
  })

  const toggle = useMutation({
    mutationFn: async ({ id, active }: { id: string; active: boolean }) => {
      await updateRow('recurring_tasks', id, { active })
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['recurring_tasks', user?.id] }),
  })

  const toggleDay = (d: number) =>
    setWeeklyDays(prev =>
      prev.includes(d) ? (prev.length > 1 ? prev.filter(x => x !== d) : prev) : [...prev, d]
    )

  return (
    <section className="bg-surface border border-border rounded-2xl p-5 space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-xs font-medium text-text-muted uppercase tracking-wider flex items-center gap-2">
          <Repeat size={14} /> {t('core.recurrence.title')}
        </h2>
        <Dialog.Root open={open} onOpenChange={v => { setOpen(v); if (!v) resetForm() }}>
          <Dialog.Trigger asChild>
            <button aria-label={t('common.add')} className="flex items-center gap-1 text-xs text-accent hover:text-accent-dim transition-colors min-h-11 px-2 focus-visible:outline-2 focus-visible:outline-accent rounded-lg">
              <Plus size={14} /> {t('common.add')}
            </button>
          </Dialog.Trigger>
          <Dialog.Portal>
            <Dialog.Overlay className="fixed inset-0 z-50 bg-bg/80 backdrop-blur-sm" />
            <Dialog.Content
              className="fixed bottom-0 left-0 right-0 z-50 bg-surface border-t border-border rounded-t-2xl p-5 shadow-2xl sm:inset-auto sm:left-1/2 sm:-translate-x-1/2 sm:top-1/2 sm:-translate-y-1/2 sm:w-full sm:max-w-md sm:rounded-2xl sm:border overflow-y-auto max-h-[90dvh]"
              style={{ paddingBottom: 'max(1.25rem, env(safe-area-inset-bottom))' }}
            >
              <div className="w-10 h-1 rounded-full bg-border mx-auto mb-4 sm:hidden" />
              <div className="flex items-center justify-between mb-4">
                <Dialog.Title className="text-base font-medium text-text">{t('core.recurrence.new')}</Dialog.Title>
                <Dialog.Close aria-label={t('common.close')} className="text-text-muted hover:text-text min-h-11 min-w-11 flex items-center justify-center focus-visible:outline-2 focus-visible:outline-accent rounded-lg"><X size={18} /></Dialog.Close>
              </div>

              <div className="space-y-4">
                {/* Title */}
                <div>
                  <label htmlFor="recurring-title" className="block text-xs text-text-muted mb-2 uppercase tracking-wider">{t('core.recurrence.task_title')}</label>
                  <input
                    id="recurring-title"
                    autoFocus value={title} onChange={e => setTitle(e.target.value)}
                    placeholder={t('core.recurrence.title_placeholder')}
                    className="w-full bg-surface-2 border border-border rounded-xl px-4 py-3 text-text focus:border-accent"
                  />
                </div>

                {/* Repeat type */}
                <div>
                  <span className="block text-xs text-text-muted mb-2 uppercase tracking-wider">{t('core.recurrence.repeat')}</span>
                  <div className="grid grid-cols-2 gap-2">
                    {REPEAT_OPTIONS.map(o => (
                      <button key={o.value} type="button" aria-pressed={repeat === o.value}
                        onClick={() => setRepeat(o.value)}
                        className={clsx(
                          'py-2 text-xs font-medium rounded-xl border transition-colors text-left px-3',
                          repeat === o.value
                            ? 'bg-accent/15 border-accent/40 text-accent'
                            : 'bg-surface-2 border-border text-text-muted hover:text-text'
                        )}>
                        {t(o.labelKey)}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Weekly — multi-day picker */}
                {repeat === 'weekly' && (
                  <div>
                    <span className="block text-xs text-text-muted mb-2 uppercase tracking-wider">{t('core.recurrence.days_of_week')}</span>
                    <div className="flex gap-1">
                      {dayOrder.map(i => (
                        <button key={i} type="button" aria-pressed={weeklyDays.includes(i)}
                          aria-label={weekdayName(formatDate, i, 'long')}
                          onClick={() => toggleDay(i)}
                          className={clsx(
                            'flex-1 py-2 text-xs font-semibold rounded-lg border transition-colors',
                            weeklyDays.includes(i)
                              ? 'bg-accent/15 border-accent/40 text-accent'
                              : 'bg-surface-2 border-border text-text-muted hover:text-text'
                          )}>
                          {weekdayName(formatDate, i).slice(0, 2)}
                        </button>
                      ))}
                    </div>
                    <p className="text-xs text-text-muted mt-2">
                      {formatList(dayOrder.filter(d => weeklyDays.includes(d)).map(d => weekdayName(formatDate, d)))}
                    </p>
                  </div>
                )}

                {/* Monthly — pick a day number */}
                {repeat === 'monthly' && (
                  <div>
                    <label htmlFor="recurring-day-of-month" className="block text-xs text-text-muted mb-2 uppercase tracking-wider">{t('core.recurrence.day_of_month')}</label>
                    <div className="flex items-center gap-3">
                      <input
                        id="recurring-day-of-month"
                        type="number" min={1} max={31}
                        value={dayOfMonth}
                        onChange={e => setDayOfMonth(Math.min(31, Math.max(1, Number(e.target.value))))}
                        className="w-24 bg-surface-2 border border-border rounded-xl px-3 py-2 text-text focus:border-accent text-center"
                      />
                      <button type="button" aria-pressed={dayOfMonth === -1}
                        onClick={() => setDayOfMonth(-1)}
                        className={clsx(
                          'px-4 py-2 text-xs font-medium rounded-xl border transition-colors',
                          dayOfMonth === -1
                            ? 'bg-accent/15 border-accent/40 text-accent'
                            : 'bg-surface-2 border-border text-text-muted hover:text-text'
                        )}>
                        {t('core.recurrence.last_day')}
                      </button>
                    </div>
                  </div>
                )}

                {/* Monthly ordinal — "first Monday" etc */}
                {repeat === 'monthly_ordinal' && (
                  <div className="space-y-3">
                    <div>
                      <span className="block text-xs text-text-muted mb-2 uppercase tracking-wider">{t('core.recurrence.which_occurrence')}</span>
                      <div className="flex flex-wrap gap-2">
                        {ORDINALS.map(o => (
                          <button key={o.value} type="button" aria-pressed={ordinal === o.value}
                            onClick={() => setOrdinal(o.value)}
                            className={clsx(
                              'px-3 py-2 text-xs font-medium rounded-lg border transition-colors',
                              ordinal === o.value
                                ? 'bg-accent/15 border-accent/40 text-accent'
                                : 'bg-surface-2 border-border text-text-muted hover:text-text'
                            )}>
                            {t(o.labelKey)}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div>
                      <span className="block text-xs text-text-muted mb-2 uppercase tracking-wider">{t('core.recurrence.day_of_week')}</span>
                      <div className="flex gap-1">
                        {dayOrder.map(i => (
                          <button key={i} type="button" aria-pressed={weekday === i}
                            aria-label={weekdayName(formatDate, i, 'long')}
                            onClick={() => setWeekday(i)}
                            className={clsx(
                              'flex-1 py-2 text-xs font-semibold rounded-lg border transition-colors',
                              weekday === i
                                ? 'bg-accent/15 border-accent/40 text-accent'
                                : 'bg-surface-2 border-border text-text-muted hover:text-text'
                            )}>
                            {weekdayName(formatDate, i).slice(0, 2)}
                          </button>
                        ))}
                      </div>
                    </div>
                    <p className="text-xs text-text-muted">
                      {t('core.recurrence.example_ordinal', { ordinal: t(ORDINALS.find(o => o.value === ordinal)?.labelKey ?? ''), weekday: weekdayName(formatDate, weekday, 'long') })}
                    </p>
                  </div>
                )}

                {/* Priority */}
                <div>
                  <span className="block text-xs text-text-muted mb-2 uppercase tracking-wider">{t('core.priority.optional')}</span>
                  <div className="flex gap-2">
                    {[
                      { v: 1, l: 'P1', cls: 'border-danger text-danger' },
                      { v: 2, l: 'P2', cls: 'border-warning text-warning' },
                      { v: 3, l: 'P3', cls: 'border-info text-info' },
                      { v: 4, l: 'P4', cls: 'border-border text-text-muted' },
                    ].map(p => (
                      <button key={p.v} type="button" aria-pressed={priority === p.v} aria-label={p.l}
                        onClick={() => setPriority(priority === p.v ? null : p.v)}
                        className={clsx(
                          'flex-1 py-2 text-xs font-bold rounded-lg border transition-all',
                          p.cls,
                          priority === p.v ? 'opacity-100 ring-2 ring-offset-1 ring-offset-surface bg-surface-2' : 'opacity-40 hover:opacity-70'
                        )}>
                        {p.l}
                      </button>
                    ))}
                  </div>
                </div>

                <button
                  onClick={() => add.mutate()}
                  disabled={!title.trim() || add.isPending}
                  className="w-full py-3 bg-accent text-bg font-medium rounded-xl hover:bg-accent-dim transition-colors disabled:opacity-50"
                >
                  {add.isPending ? t('core.common.saving') : t('core.recurrence.create')}
                </button>
              </div>
            </Dialog.Content>
          </Dialog.Portal>
        </Dialog.Root>
      </div>

      {templates.length === 0 ? (
        <p className="text-xs text-text-muted py-2">
          {t('core.recurrence.empty_hint')}
        </p>
      ) : (
        <div className="space-y-2">
          {templates.map(task => (
            <div key={task.id} className="flex items-center gap-3 p-3 bg-surface-2 rounded-xl border border-border">
              <button
                type="button"
                aria-pressed={task.active}
                aria-label={task.active ? t('core.recurrence.toggle_active', { title: task.title }) : t('core.recurrence.toggle_paused', { title: task.title })}
                onClick={() => toggle.mutate({ id: task.id, active: !task.active })}
                className={clsx(
                  'w-5 h-5 rounded border flex-shrink-0 flex items-center justify-center transition-colors',
                  task.active ? 'bg-accent border-accent' : 'border-border bg-transparent'
                )}
              >
                {task.active && <Check size={11} className="text-bg" strokeWidth={3} />}
              </button>
              <div className="flex-1 min-w-0">
                <p className={clsx('text-sm font-medium truncate', task.active ? 'text-text' : 'text-text-muted line-through')}>
                  {task.title}
                </p>
                <p className="text-xs text-text-muted">{repeatLabel(task, t, formatDate, formatList)}</p>
              </div>
              <button
                type="button"
                aria-label={t('core.recurrence.delete_named', { title: task.title })}
                onClick={() => remove.mutate(task.id)}
                className="text-text-muted hover:text-danger transition-colors p-2 min-h-11 min-w-11 flex items-center justify-center flex-shrink-0 focus-visible:outline-2 focus-visible:outline-accent rounded-lg"
              >
                <Trash2 size={14} />
              </button>
            </div>
          ))}
        </div>
      )}
    </section>
  )
}
