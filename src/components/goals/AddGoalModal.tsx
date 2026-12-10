import React, { useId, useState } from 'react'
import * as Dialog from '@radix-ui/react-dialog'
import {
  Plus,
  X,
  Activity,
  Dumbbell,
  DollarSign,
  BookOpen,
  Briefcase,
  Users,
  Compass,
  Palette,
  Map,
  Calendar,
  Sparkles,
  Check
} from 'lucide-react'
import { useGoalMutations } from '../../hooks/useGoalMutations'
import { useTranslation, parseLocalizedNumber } from '../../i18n'
import { useUserSettings } from '../../hooks/useUserSettings'

type TrackerType = 'target' | 'habit' | 'average' | 'project'
type MeasurementType = 'count' | 'currency' | 'time' | 'percentage' | 'binary'

const CATEGORIES = [
  { name: 'Health', icon: Activity, color: 'text-info bg-info/10 border-info/20' },
  { name: 'Fitness', icon: Dumbbell, color: 'text-danger bg-danger/10 border-danger/20' },
  { name: 'Finance', icon: DollarSign, color: 'text-success bg-success/10 border-success/20' },
  { name: 'Learning', icon: BookOpen, color: 'text-accent bg-accent/10 border-accent/20' },
  { name: 'Career', icon: Briefcase, color: 'text-warning bg-warning/10 border-warning/20' },
  { name: 'Relationships', icon: Users, color: 'text-info bg-info/10 border-info/20' },
  { name: 'Mindfulness', icon: Compass, color: 'text-accent bg-accent/10 border-accent/20' },
  { name: 'Creative', icon: Palette, color: 'text-warning bg-warning/10 border-warning/20' },
  { name: 'Travel', icon: Map, color: 'text-success bg-success/10 border-success/20' },
  { name: 'Routine', icon: Calendar, color: 'text-accent bg-accent/10 border-accent/20' },
]

const TEMPLATES = [
  {
    category: 'Health',
    id: 'water',
    tracker_type: 'average' as TrackerType,
    measurement_type: 'count' as MeasurementType,
    target: 8,
    habit_schedule: { frequency: 'daily' as const, days: [] }
  },
  {
    category: 'Fitness',
    id: 'gym',
    tracker_type: 'habit' as TrackerType,
    measurement_type: 'binary' as MeasurementType,
    target: 1,
    habit_schedule: { frequency: 'daily' as const, days: [1, 3, 5] } // Mon, Wed, Fri
  },
  {
    category: 'Finance',
    id: 'emergency',
    tracker_type: 'target' as TrackerType,
    measurement_type: 'currency' as MeasurementType,
    target: 5000,
    habit_schedule: { frequency: 'daily' as const, days: [] }
  },
  {
    category: 'Learning',
    id: 'read',
    tracker_type: 'habit' as TrackerType,
    measurement_type: 'binary' as MeasurementType,
    target: 1,
    habit_schedule: { frequency: 'daily' as const, days: [] }
  },
  {
    category: 'Career',
    id: 'jobs',
    tracker_type: 'target' as TrackerType,
    measurement_type: 'count' as MeasurementType,
    target: 10,
    habit_schedule: { frequency: 'daily' as const, days: [] }
  },
  {
    category: 'Relationships',
    id: 'family',
    tracker_type: 'habit' as TrackerType,
    measurement_type: 'binary' as MeasurementType,
    target: 1,
    habit_schedule: { frequency: 'weekly' as const, days: [0] } // Sunday
  },
  {
    category: 'Mindfulness',
    id: 'meditate',
    tracker_type: 'habit' as TrackerType,
    measurement_type: 'binary' as MeasurementType,
    target: 1,
    habit_schedule: { frequency: 'daily' as const, days: [] }
  },
  {
    category: 'Creative',
    id: 'instrument',
    tracker_type: 'habit' as TrackerType,
    measurement_type: 'binary' as MeasurementType,
    target: 1,
    habit_schedule: { frequency: 'daily' as const, days: [] }
  },
  {
    category: 'Travel',
    id: 'trip',
    tracker_type: 'project' as TrackerType,
    measurement_type: 'binary' as MeasurementType,
    target: 1,
    habit_schedule: { frequency: 'daily' as const, days: [] },
  },
  {
    category: 'Routine',
    id: 'wake',
    tracker_type: 'habit' as TrackerType,
    measurement_type: 'binary' as MeasurementType,
    target: 1,
    habit_schedule: { frequency: 'daily' as const, days: [1, 2, 3, 4, 5] }
  }
]

const DAY_VALUES = [0, 1, 2, 3, 4, 5, 6]

import { useProjectsQuery } from '../../hooks/useProjectsQuery'
import { SheetSelect } from '../SheetSelect'

interface Props {
  open?: boolean
  onOpenChange?: (open: boolean) => void
}

export function AddGoalModal({ open: openProp, onOpenChange }: Props = {}) {
  const { t, locale, formatDate } = useTranslation()
  const uid = useId()
  const { data: settings } = useUserSettings()
  const currency = settings?.currency ?? 'USD'
  const dayValues = locale === 'fr' ? [1, 2, 3, 4, 5, 6, 0] : DAY_VALUES
  const weekdayLabel = (value: number, style: 'narrow' | 'long') =>
    formatDate(new Date(2024, 0, 1 + ((value + 6) % 7)), { weekday: style })
  const [openState, setOpenState] = useState(false)
  const isControlled = openProp !== undefined
  const open = isControlled ? openProp : openState
  const setOpen = (v: boolean) => {
    if (isControlled) onOpenChange?.(v)
    else setOpenState(v)
  }
  const [name, setName] = useState('')
  const [trackerType, setTrackerType] = useState<TrackerType>('target')
  const [category, setCategory] = useState('Health')
  const [target, setTarget] = useState('10')
  const [measurementType, setMeasurementType] = useState<MeasurementType>('count')
  const [startDate, setStartDate] = useState(() => new Date().toISOString().split('T')[0])
  const [endDate, setEndDate] = useState('')
  const [habitFrequency, setHabitFrequency] = useState<'daily' | 'weekly'>('daily')
  const [habitDays, setHabitDays] = useState<number[]>([])
  const [initialMilestones, setInitialMilestones] = useState('')
  const [projectId, setProjectId] = useState('')
  const [justCreated, setJustCreated] = useState(false)

  const { data: projects } = useProjectsQuery()
  const { addGoal, addMilestone } = useGoalMutations()

  const handleSelectTemplate = (tpl: typeof TEMPLATES[number]) => {
    setName(t(`domains.goals.templates.${tpl.id}.name`))
    setTrackerType(tpl.tracker_type)
    setCategory(tpl.category)
    setTarget(tpl.target.toString())
    setMeasurementType(tpl.measurement_type)
    setHabitFrequency(tpl.habit_schedule.frequency)
    setHabitDays(tpl.habit_schedule.days)
    setInitialMilestones(tpl.id === 'trip' ? t('domains.goals.templates.trip.milestones') : '')
  }

  const toggleDay = (day: number) => {
    setHabitDays(prev =>
      prev.includes(day) ? prev.filter(d => d !== day) : [...prev, day].sort()
    )
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!name.trim()) return

    const parsedTarget = trackerType === 'habit' ? 1 : parseLocalizedNumber(target) || 0

    // Add Goal
    const goal = await addGoal.mutateAsync({
      name: name.trim(),
      target: parsedTarget,
      goal_type: endDate ? 'year' : 'general', // SMART structure automatically maps to 'year' / has deadline
      measurement_type: trackerType === 'habit' ? 'binary' : measurementType,
      start_date: startDate || undefined,
      end_date: endDate || undefined,
      tracker_type: trackerType,
      category: category,
      habit_schedule: trackerType === 'habit' ? {
        frequency: habitFrequency,
        days: habitDays
      } : undefined,
      project_id: projectId || null,
    })

    // If it is a project with initial milestones
    if (goal && trackerType === 'project' && initialMilestones.trim()) {
      const titles = initialMilestones.split(',').map(t => t.trim()).filter(Boolean)
      for (const title of titles) {
        await addMilestone.mutateAsync({
          goal_id: goal.id,
          title
        })
      }
    }

    // Reset Form
    setName('')
    setTrackerType('target')
    setCategory('Health')
    setTarget('10')
    setMeasurementType('count')
    setStartDate(new Date().toISOString().split('T')[0])
    setEndDate('')
    setHabitFrequency('daily')
    setHabitDays([])
    setInitialMilestones('')
    setProjectId('')
    setJustCreated(true)
    setTimeout(() => {
      setJustCreated(false)
      setOpen(false)
    }, 700)
  }

  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      {!isControlled && (
        <Dialog.Trigger asChild>
          <button aria-label={t('domains.goals.newGoal')} className="w-full flex items-center justify-center gap-2 py-4 bg-surface-2 border border-dashed border-border rounded-2xl text-text-secondary hover:text-text hover:border-text-muted transition-all duration-200 text-sm font-medium shadow-sm hover:shadow active:scale-98">
            <Plus size={16} /> {t('domains.goals.newGoal')}
          </button>
        </Dialog.Trigger>
      )}
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-bg/80 backdrop-blur-sm animate-in fade-in duration-200" />
        <Dialog.Content
          className="fixed bottom-0 left-0 right-0 z-50 bg-surface border-t border-border rounded-t-3xl p-5 shadow-2xl overflow-y-auto max-h-[92vh] sm:inset-auto sm:left-1/2 sm:-translate-x-1/2 sm:top-1/2 sm:-translate-y-1/2 sm:w-full sm:max-w-lg sm:rounded-2xl sm:border sm:max-h-[85vh] animate-in slide-in-from-bottom sm:zoom-in-95 duration-200"
          style={{ paddingBottom: 'max(1.25rem, env(safe-area-inset-bottom))' }}
        >
          <div className="w-10 h-1 rounded-full bg-border mx-auto mb-4 sm:hidden" />
          <div className="flex items-center justify-between mb-4">
            <div>
              <Dialog.Title className="text-base font-semibold text-text">{t('domains.goals.createNewGoal')}</Dialog.Title>
              <Dialog.Description className="text-xs text-text-muted mt-0.5">
                {t('domains.goals.smartSubtitle')}
              </Dialog.Description>
            </div>
            <Dialog.Close aria-label={t('common.close')} className="p-2 min-w-11 min-h-11 flex items-center justify-center rounded-full hover:bg-surface-2 text-text-muted hover:text-text transition-colors">
              <X size={16} />
            </Dialog.Close>
          </div>

          {/* Templates Section */}
          <div className="mb-5">
            <div className="flex items-center gap-1 text-xs font-bold text-text-secondary uppercase tracking-wider mb-2">
              <Sparkles size={11} className="text-accent" /> {t('domains.goals.templatesTitle')}
            </div>
            <div className="flex gap-3 overflow-x-auto pb-2 scrollbar-none snap-x -mx-5 px-5">
              {TEMPLATES.map((tpl, i) => {
                const catDef = CATEGORIES.find(c => c.name === tpl.category)
                const Icon = catDef?.icon || Activity
                return (
                  <button
                    key={i}
                    type="button"
                    onClick={() => handleSelectTemplate(tpl)}
                    className="flex-shrink-0 w-36 snap-start bg-surface-2 border border-border/80 hover:border-accent/40 rounded-xl p-3 text-left transition-all duration-200 group"
                  >
                    <div className="flex items-center justify-between mb-2">
                      <span className={`p-2 rounded-lg border text-xs font-medium ${catDef?.color || ''}`}>
                        <Icon size={12} />
                      </span>
                      <span className="text-xs font-semibold uppercase tracking-wider text-text-muted group-hover:text-accent transition-colors">
                        {t(`domains.goals.type${tpl.tracker_type[0].toUpperCase()}${tpl.tracker_type.slice(1)}`)}
                      </span>
                    </div>
                    <h4 className="text-xs font-semibold text-text line-clamp-2 leading-snug">
                      {t(`domains.goals.templates.${tpl.id}.name`)}
                    </h4>
                  </button>
                )
              })}
            </div>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            {/* Goal name */}
            <div>
              <label htmlFor={`${uid}-goal-name`} className="block text-xs font-bold text-text-secondary mb-2 uppercase tracking-wider">{t('domains.goals.goalName')}</label>
              <input id={`${uid}-goal-name`}
                autoFocus
                type="text"
                required
                placeholder={t('domains.goals.goalNamePlaceholder')} aria-label={t('domains.goals.goalName')}
                value={name}
                onChange={e => setName(e.target.value)}
                className="w-full bg-surface-2 border border-border focus:border-accent rounded-xl px-4 py-2 text-sm text-text placeholder-text-muted transition-colors"
              />
            </div>

            {/* Tracker Type Selection */}
            <div>
              <span id={`${uid}-tracker-type`} className="block text-xs font-bold text-text-secondary mb-2 uppercase tracking-wider">{t('domains.goals.trackerType')}</span>
              <div role="group" aria-labelledby={`${uid}-tracker-type`} className="grid grid-cols-4 gap-2">
                {(['target', 'habit', 'average', 'project'] as TrackerType[]).map(tt => (
                  <button
                    key={tt}
                    type="button"
                    aria-pressed={trackerType === tt}
                    onClick={() => {
                      setTrackerType(tt)
                      if (tt === 'habit') {
                        setMeasurementType('binary')
                      } else if (tt === 'project') {
                        setMeasurementType('count')
                      }
                    }}
                    className={`py-2 px-1 rounded-xl text-xs font-semibold border transition-all text-center break-words min-h-11 ${
                      trackerType === tt
                        ? 'bg-accent/10 border-accent text-accent shadow-sm'
                        : 'border-border text-text-secondary hover:text-text hover:bg-surface-2'
                    }`}
                  >
                    {t(`domains.goals.type${tt[0].toUpperCase()}${tt.slice(1)}`)}
                  </button>
                ))}
              </div>
            </div>

            {/* Category Select Chips */}
            <div>
              <span id={`${uid}-category`} className="block text-xs font-bold text-text-secondary mb-2 uppercase tracking-wider">{t('domains.goals.category')}</span>
              <div role="group" aria-labelledby={`${uid}-category`} className="flex flex-wrap gap-2 max-h-24 overflow-y-auto pr-1">
                {CATEGORIES.map(cat => {
                  const Icon = cat.icon
                  const isSelected = category === cat.name
                  return (
                    <button
                      key={cat.name}
                      type="button"
                      aria-pressed={isSelected}
                      onClick={() => setCategory(cat.name)}
                      className={`flex items-center gap-2 px-3 py-2 rounded-full text-xs border transition-colors ${
                        isSelected
                          ? 'border-accent text-accent bg-accent/10 font-medium'
                          : 'border-border text-text-secondary hover:text-text hover:bg-surface-2'
                      }`}
                    >
                      <Icon size={12} />
                      {t(`goals.categories.${cat.name}`, cat.name)}
                    </button>
                  )
                })}
              </div>
            </div>

            {/* Habit Schedule Config */}
            {trackerType === 'habit' && (
              <div className="bg-surface-2 border border-border/80 rounded-2xl p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-text">{t('domains.goals.frequency')}</span>
                  <div className="flex border border-border rounded-lg overflow-hidden p-0.5 bg-surface">
                    {(['daily', 'weekly'] as const).map(f => (
                      <button
                        key={f}
                        type="button"
                        aria-pressed={habitFrequency === f}
                        onClick={() => setHabitFrequency(f)}
                        className={`px-3 py-1 text-xs font-semibold rounded-md transition-colors min-h-11 ${
                          habitFrequency === f ? 'bg-surface-2 text-text' : 'text-text-muted hover:text-text'
                        }`}
                      >
                        {t(f === 'daily' ? 'domains.goals.freqDaily' : 'domains.goals.freqWeekly')}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <span className="block text-xs font-bold text-text-secondary uppercase tracking-wider mb-2">{t('domains.goals.scheduledDaysOptional')}</span>
                  <div className="flex justify-between">
                    {dayValues.map(value => {
                      const active = habitDays.includes(value)
                      return (
                        <button
                          key={value}
                          type="button"
                          aria-pressed={active}
                          aria-label={weekdayLabel(value, 'long')}
                          onClick={() => toggleDay(value)}
                          className={`w-11 h-11 rounded-full border text-xs font-semibold flex items-center justify-center transition-all ${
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
                  <p className="text-xs text-text-muted mt-2">
                    {t('domains.goals.noDaysHint')}
                  </p>
                </div>
              </div>
            )}

            {/* Target Value, Measure Unit (Target / Average) */}
            {trackerType !== 'habit' && trackerType !== 'project' && (
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor={`${uid}-target`} className="block text-xs font-bold text-text-secondary mb-2 uppercase tracking-wider">
                    {t(trackerType === 'average' ? 'domains.goals.targetAverage' : 'domains.goals.targetGoal')}
                  </label>
                  <input id={`${uid}-target`}
                    type="text"
                    inputMode="decimal"
                    required
                    aria-label={t(trackerType === 'average' ? 'domains.goals.targetAverage' : 'domains.goals.targetGoal')}
                    placeholder={t('domains.goals.targetPlaceholder')}
                    value={target}
                    onChange={e => setTarget(e.target.value)}
                    className="w-full bg-surface-2 border border-border focus:border-accent rounded-xl px-4 py-2 text-sm text-text transition-colors"
                  />
                </div>
                <div>
                  <label htmlFor={`${uid}-measure-unit`} className="block text-xs font-bold text-text-secondary mb-2 uppercase tracking-wider">{t('domains.goals.measureUnit')}</label>
                  <SheetSelect id={`${uid}-measure-unit`}
                    label={t('domains.goals.measureUnit')}
                    value={measurementType}
                    onChange={(v) => setMeasurementType(v as MeasurementType)}
                    options={[
                      { value: 'count', label: t('domains.goals.unitCount') },
                      { value: 'currency', label: t('domains.goals.unitCurrency', { currency }) },
                      { value: 'time', label: t('domains.goals.unitTime') },
                      { value: 'percentage', label: t('domains.goals.unitPercentage') },
                    ]}
                  />
                </div>
              </div>
            )}

            {/* Initial Milestones Input for Project Tracker */}
            {trackerType === 'project' && (
              <div>
                <label htmlFor={`${uid}-initial-milestones`} className="block text-xs font-bold text-text-secondary mb-2 uppercase tracking-wider">{t('domains.goals.initialMilestones')}</label>
                <textarea id={`${uid}-initial-milestones`}
                  placeholder={t('domains.goals.initialMilestonesPlaceholder')} aria-label={t('domains.goals.initialMilestones')}
                  rows={2}
                  value={initialMilestones}
                  onChange={e => setInitialMilestones(e.target.value)}
                  className="w-full bg-surface-2 border border-border focus:border-accent rounded-xl px-4 py-2 text-sm text-text placeholder-text-muted transition-colors resize-none"
                />
              </div>
            )}

            {/* Link to Project */}
            <div>
              <label htmlFor={`${uid}-link-project`} className="block text-xs font-bold text-text-secondary mb-2 uppercase tracking-wider">
                {t('domains.goals.linkProjectOptional')}
              </label>
              <SheetSelect id={`${uid}-link-project`}
                label={t('domains.goals.linkProject')}
                value={projectId}
                onChange={setProjectId}
                placeholder={t('domains.goals.noProject')}
                options={[{ value: '', label: t('domains.goals.noProject') }, ...(projects?.filter(p => !p.archived).map(p => ({ value: p.id, label: p.name })) ?? [])]}
              />
            </div>

            {/* Date / Deadline Selector (SMART) */}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor={`${uid}-start-date`} className="block text-xs font-bold text-text-secondary mb-2 uppercase tracking-wider">{t('domains.goals.startDate')}</label>
                <input id={`${uid}-start-date`}
                  type="date"
                  value={startDate}
                  onChange={e => setStartDate(e.target.value)}
                  className="w-full bg-surface-2 border border-border focus:border-accent rounded-xl px-4 py-2 text-sm text-text transition-colors"
                />
              </div>
              <div>
                <label htmlFor={`${uid}-deadline`} className="block text-xs font-bold text-text-secondary mb-2 uppercase tracking-wider">{t('domains.goals.deadlineSmart')}</label>
                <input id={`${uid}-deadline`}
                  type="date"
                  value={endDate}
                  onChange={e => setEndDate(e.target.value)}
                  className="w-full bg-surface-2 border border-border focus:border-accent rounded-xl px-4 py-2 text-sm text-text transition-colors"
                />
              </div>
            </div>

            {/* Submit Button */}
            <button aria-label={justCreated ? t('domains.goals.createdExcl') : addGoal.isPending ? t('domains.goals.creating') : t('domains.goals.createGoal')}
              type="submit"
              disabled={!name.trim() || addGoal.isPending || justCreated}
              className={`w-full font-semibold rounded-xl py-3 active:scale-[0.99] transition-all duration-300 disabled:opacity-50 text-sm shadow-sm flex items-center justify-center gap-2 ${justCreated ? 'bg-success text-bg' : 'bg-accent text-bg hover:bg-accent-dim'}`}
            >
              {justCreated && <Check size={16} />}
              {justCreated ? t('domains.goals.createdExcl') : addGoal.isPending ? t('domains.goals.creating') : t('domains.goals.createGoal')}
            </button>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
