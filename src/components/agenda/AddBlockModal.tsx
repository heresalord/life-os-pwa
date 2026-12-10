import React, { useId, useState, useEffect } from 'react'
import * as Dialog from '@radix-ui/react-dialog'
import { Plus, X, Trash2, Clock, RotateCcw } from 'lucide-react'
import { useAgendaMutations } from '../../hooks/useAgendaMutations'
import type { AgendaBlock } from '../../types/models'
import clsx from 'clsx'
import { haptic } from '../../lib/haptic'
import { useTranslation } from '../../i18n'
import { ConfirmDialog } from '../ConfirmDialog'

// Monday-first order; labels are localized at render time (2024-01-07 was a Sunday).
const DAYS_OF_WEEK = [1, 2, 3, 4, 5, 6, 0]

export type RecurrenceType = 'none' | 'daily' | 'weekdays' | 'weekly' | 'monthly'

export interface BlockModalProps {
  date: string
  block?: AgendaBlock | null
  open?: boolean
  onOpenChange?: (open: boolean) => void
  trigger?: React.ReactNode
}

export function BlockModal({
  date,
  block,
  open: controlledOpen,
  onOpenChange: controlledOnOpenChange,
  trigger
}: BlockModalProps) {
  const { t, formatDate } = useTranslation()
  const uid = useId()
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false)
  const [internalOpen, setInternalOpen] = useState(false)
  const isControlled = controlledOpen !== undefined
  const open = isControlled ? controlledOpen : internalOpen
  const setOpen = isControlled ? (controlledOnOpenChange ?? (() => {})) : setInternalOpen

  const isEditing = !!block
  const isVirtual = block?.id?.startsWith('virtual__')

  const [description, setDescription] = useState('')
  const [startTime, setStartTime] = useState('09:00')
  const [endTime, setEndTime] = useState('10:00')
  const [allDay, setAllDay] = useState(false)
  
  // Recurrence state
  const [repeatType, setRepeatType] = useState<RecurrenceType>('none')
  const [selectedDays, setSelectedDays] = useState<number[]>([])
  const [hasEndDate, setHasEndDate] = useState(false)
  const [endDate, setEndDate] = useState('')

  const { addBlock, updateBlock, deleteBlock } = useAgendaMutations(date)

  // Initialize form state when opening or when block changes
  useEffect(() => {
    if (open) {
      if (block) {
        setDescription(block.description || '')
        setStartTime(block.start_time || '09:00')
        setEndTime(block.end_time || '10:00')
        setAllDay(!!block.all_day)

        const rec = block.recurrence as any
        if (rec) {
          setRepeatType(rec.type || 'none')
          if (Array.isArray(rec.days)) {
            setSelectedDays(rec.days)
          } else {
            // Default to day of original block's date
            const dt = new Date((block.date || date) + 'T12:00:00')
            setSelectedDays([dt.getDay()])
          }
          if (rec.end_date) {
            setHasEndDate(true)
            setEndDate(rec.end_date)
          } else {
            setHasEndDate(false)
            setEndDate('')
          }
        } else {
          setRepeatType('none')
          const dt = new Date(date + 'T12:00:00')
          setSelectedDays([dt.getDay()])
          setHasEndDate(false)
          setEndDate('')
        }
      } else {
        setDescription('')
        setStartTime('09:00')
        setEndTime('10:00')
        setAllDay(false)
        setRepeatType('none')
        const dt = new Date(date + 'T12:00:00')
        setSelectedDays([dt.getDay()])
        setHasEndDate(false)
        setEndDate('')
      }
    }
  }, [open, block, date])

  const toggleDay = (dayIndex: number) => {
    haptic('light')
    setSelectedDays(prev => {
      if (prev.includes(dayIndex)) {
        // Prevent deselecting all days
        if (prev.length === 1) return prev
        return prev.filter(d => d !== dayIndex)
      } else {
        return [...prev, dayIndex].sort()
      }
    })
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!description.trim()) return
    if (!allDay && startTime >= endTime) return

    let recurrencePayload: any = null
    if (repeatType !== 'none') {
      recurrencePayload = {
        type: repeatType,
        ...(repeatType === 'weekly' ? { days: selectedDays } : {}),
        ...(hasEndDate && endDate ? { end_date: endDate } : {})
      }
    }

    if (isEditing && block) {
      await updateBlock.mutateAsync({
        id: block.id,
        updates: {
          description: description.trim(),
          start_time: allDay ? '00:00' : startTime,
          end_time: allDay ? '23:59' : endTime,
          all_day: allDay,
          recurrence: recurrencePayload,
        }
      })
    } else {
      await addBlock.mutateAsync({
        description: description.trim(),
        start_time: allDay ? '00:00' : startTime,
        end_time: allDay ? '23:59' : endTime,
        all_day: allDay,
        recurrence: recurrencePayload,
        date
      })
    }

    haptic('success')
    setOpen(false)
  }

  const handleDelete = () => {
    if (!block) return
    setConfirmDeleteOpen(true)
  }

  const confirmDelete = async () => {
    if (!block) return
    haptic('medium')
    await deleteBlock.mutateAsync(block.id)
    setConfirmDeleteOpen(false)
    setOpen(false)
  }

  const dayNameOnCurrentDate = formatDate(new Date(date + 'T12:00:00'), { weekday: 'long' })

  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      {trigger ? (
        <Dialog.Trigger asChild>{trigger}</Dialog.Trigger>
      ) : !isControlled ? (
        <Dialog.Trigger asChild>
          <button aria-label={t('core.agenda.schedule_block')} className="w-full flex items-center justify-center gap-2 py-3 bg-surface-2 border border-dashed border-border rounded-xl text-text-secondary hover:text-text hover:border-text-muted transition-colors text-sm font-medium">
            <Plus size={18} /> {t('core.agenda.schedule_block')}
          </button>
        </Dialog.Trigger>
      ) : null}

      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-bg/80 backdrop-blur-sm animate-in fade-in-0 duration-200" />
        <Dialog.Content
          className="fixed bottom-0 left-0 right-0 z-50 bg-surface border-t border-border rounded-t-2xl p-5 shadow-2xl max-h-[90dvh] overflow-y-auto sm:inset-auto sm:left-1/2 sm:-translate-x-1/2 sm:top-1/2 sm:-translate-y-1/2 sm:w-full sm:max-w-md sm:rounded-2xl sm:border animate-in slide-in-from-bottom-4 sm:zoom-in-95 duration-200"
          style={{ paddingBottom: 'max(1.25rem, env(safe-area-inset-bottom))' }}
        >
          <div className="w-10 h-1 rounded-full bg-border mx-auto mb-4 sm:hidden" />
          
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-xl bg-accent/10 text-accent flex items-center justify-center">
                <Clock size={16} />
              </div>
              <Dialog.Title className="text-base font-semibold text-text">
                {isEditing ? t('core.agenda.edit_block') : t('core.agenda.new_block')}
              </Dialog.Title>
            </div>
            <Dialog.Close aria-label={t('common.close')} className="w-11 h-11 rounded-full flex items-center justify-center text-text-muted hover:text-text hover:bg-surface-2 transition-colors focus-visible:outline-2 focus-visible:outline-accent">
              <X size={18} />
            </Dialog.Close>
          </div>

          {isVirtual && (
            <div className="mb-4 p-2.5 rounded-xl bg-accent/10 border border-accent/20 text-xs text-accent flex items-center gap-2">
              <RotateCcw size={14} className="shrink-0" />
              <span>{t('core.agenda.series_notice')}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {/* Description */}
            <div>
              <label htmlFor="block-title" className="block text-xs font-semibold text-text-muted mb-1.5 uppercase tracking-wider">
                {t('core.agenda.block_title')}
              </label>
              <input
                id="block-title"
                autoFocus
                required
                value={description}
                onChange={e => setDescription(e.target.value)}
                placeholder={t('core.agenda.block_placeholder')}
                className="w-full bg-surface-2 border border-border focus:border-accent rounded-xl px-4 py-2.5 text-sm text-text transition-all font-medium"
              />
            </div>

            {/* All Day Toggle */}
            <div className="flex items-center justify-between bg-surface-2/60 p-3 rounded-xl border border-border/50">
              <span className="text-xs font-semibold text-text">{t('core.agenda.all_day_event_toggle')}</span>
              <button
                type="button"
                role="switch"
                aria-checked={allDay}
                aria-label={t('core.agenda.all_day_event_toggle')}
                onClick={() => {
                  haptic('light')
                  setAllDay(v => !v)
                }}
                className={clsx(
                  'w-11 h-6 rounded-full transition-colors relative cursor-pointer',
                  allDay ? 'bg-accent' : 'bg-surface-2 border border-border'
                )}
              >
                <div
                  className={clsx(
                    'w-4 h-4 rounded-full bg-white transition-transform absolute top-1',
                    allDay ? 'translate-x-6' : 'translate-x-1'
                  )}
                />
              </button>
            </div>

            {/* Time Pickers (if not all day) */}
            {!allDay && (
              <div className="grid grid-cols-2 gap-3 animate-in fade-in duration-150">
                <div>
                  <label htmlFor="block-start" className="block text-xs font-semibold text-text-muted mb-1.5 uppercase tracking-wider">
                    {t('core.agenda.start')}
                  </label>
                  <input
                    id="block-start"
                    type="time"
                    required={!allDay}
                    value={startTime}
                    onChange={e => setStartTime(e.target.value)}
                    className="w-full bg-surface-2 border border-border focus:border-accent rounded-xl px-3 py-2 text-sm font-semibold text-text transition-all"
                  />
                </div>
                <div>
                  <label htmlFor="block-end" className="block text-xs font-semibold text-text-muted mb-1.5 uppercase tracking-wider">
                    {t('core.agenda.end')}
                  </label>
                  <input
                    id="block-end"
                    type="time"
                    required={!allDay}
                    value={endTime}
                    onChange={e => setEndTime(e.target.value)}
                    min={startTime}
                    className="w-full bg-surface-2 border border-border focus:border-accent rounded-xl px-3 py-2 text-sm font-semibold text-text transition-all"
                  />
                </div>
              </div>
            )}

            {!allDay && startTime >= endTime && (
              <p role="alert" className="text-xs text-danger font-medium">{t('tasks.time_error_end')}</p>
            )}

            {/* Google Calendar-Style Recurrence Section */}
            <div className="space-y-3 pt-2 border-t border-border/40">
              <div className="flex items-center justify-between">
                <label htmlFor="block-repeat" className="flex items-center gap-1.5 text-xs font-semibold text-text">
                  <RotateCcw size={13} className="text-accent" />
                  <span>{t('core.agenda.repeat')}</span>
                </label>
                <select
                  id="block-repeat"
                  value={repeatType}
                  onChange={e => {
                    haptic('light')
                    setRepeatType(e.target.value as RecurrenceType)
                  }}
                  className="bg-surface-2 border border-border rounded-xl px-3 py-1.5 text-xs font-semibold text-text focus:border-accent cursor-pointer"
                >
                  <option value="none">{t('core.agenda.repeat_none')}</option>
                  <option value="daily">{t('core.agenda.repeat_daily')}</option>
                  <option value="weekdays">{t('core.agenda.repeat_weekdays')}</option>
                  <option value="weekly">{t('core.agenda.repeat_weekly')}</option>
                  <option value="monthly">{t('core.agenda.repeat_monthly')}</option>
                </select>
              </div>

              {/* Day of Week Selector for Weekly Recurrence */}
              {repeatType === 'weekly' && (
                <div className="space-y-2 p-3 bg-surface-2/40 border border-border/50 rounded-xl animate-in fade-in duration-200">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-text-muted uppercase tracking-wider">
                      {t('core.agenda.repeat_on')}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        const targetDay = new Date(date + 'T12:00:00').getDay()
                        setSelectedDays([targetDay])
                      }}
                      className="text-xs text-accent hover:underline cursor-pointer"
                    >
                      {t('core.agenda.every_weekday', { weekday: dayNameOnCurrentDate })}
                    </button>
                  </div>
                  
                  {/* Days of week chips */}
                  <div className="grid grid-cols-7 gap-1">
                    {DAYS_OF_WEEK.map(dayIndex => {
                      const isSelected = selectedDays.includes(dayIndex)
                      const full = formatDate(new Date(2024, 0, 7 + dayIndex), { weekday: 'long', timeZone: 'UTC' })
                      const label = formatDate(new Date(2024, 0, 7 + dayIndex), { weekday: 'narrow', timeZone: 'UTC' })
                      return (
                        <button
                          key={dayIndex}
                          type="button"
                          title={full}
                          aria-label={full}
                          aria-pressed={isSelected}
                          onClick={() => toggleDay(dayIndex)}
                          className={clsx(
                            'h-9 rounded-lg text-xs font-bold transition-all flex items-center justify-center cursor-pointer',
                            isSelected
                              ? 'bg-accent text-bg shadow-xs font-extrabold'
                              : 'bg-surface border border-border/70 text-text-muted hover:text-text hover:border-text-muted'
                          )}
                        >
                          {label}
                        </button>
                      )
                    })}
                  </div>
                </div>
              )}

              {/* Optional End Date for repeating events */}
              {repeatType !== 'none' && (
                <div className="flex items-center justify-between gap-2 pt-1 text-xs">
                  <label htmlFor={`${uid}-ends-on-date`} className="flex items-center gap-2 cursor-pointer select-none text-text-secondary">
                    <input id={`${uid}-ends-on-date`}
                      type="checkbox"
                      checked={hasEndDate}
                      onChange={e => {
                        setHasEndDate(e.target.checked)
                        if (e.target.checked && !endDate) {
                          setEndDate(date)
                        }
                      }}
                      className="rounded border-border text-accent focus:ring-accent w-3.5 h-3.5"
                    />
                    <span>{t('core.agenda.ends_on_date')}</span>
                  </label>
                  {hasEndDate && (
                    <input
                      type="date"
                      value={endDate}
                      min={date}
                      onChange={e => setEndDate(e.target.value)}
                      className="bg-surface-2 border border-border rounded-lg px-2 py-1 text-xs text-text focus:border-accent"
                    />
                  )}
                </div>
              )}
            </div>

            {/* Actions */}
            <div className="pt-2 flex items-center gap-2.5">
              {isEditing && (
                <button
                  type="button"
                  onClick={handleDelete}
                  disabled={deleteBlock.isPending}
                  className="p-3 text-danger bg-danger/10 hover:bg-danger/20 rounded-xl transition-colors shrink-0 cursor-pointer"
                  aria-label={t('core.agenda.delete_block')} title={t('core.agenda.delete_block')}
                >
                  <Trash2 size={18} />
                </button>
              )}
              <button
                type="submit"
                disabled={!description.trim() || (!allDay && startTime >= endTime) || addBlock.isPending || updateBlock.isPending}
                className="flex-1 bg-accent text-bg font-semibold rounded-xl py-3 hover:bg-accent/90 transition-colors disabled:opacity-50 text-sm shadow-xs cursor-pointer active:scale-[0.99]"
              >
                {addBlock.isPending || updateBlock.isPending
                  ? t('core.common.saving')
                  : isEditing
                  ? t('core.common.save_changes')
                  : t('core.agenda.schedule_block')}
              </button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
      <ConfirmDialog
        open={confirmDeleteOpen}
        title={isVirtual ? t('core.agenda.delete_series_confirm') : t('core.agenda.delete_block_confirm')}
        confirmLabel={t('common.delete')}
        cancelLabel={t('common.cancel')}
        danger
        onConfirm={confirmDelete}
        onCancel={() => setConfirmDeleteOpen(false)}
      />
    </Dialog.Root>
  )
}

// Keep AddBlockModal alias for drop-in compatibility
export const AddBlockModal = BlockModal
export const EditBlockModal = BlockModal
