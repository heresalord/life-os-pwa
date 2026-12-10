import { useId, useState, useEffect } from 'react'
import { X, Calendar, Clock, Tag, Folder, AlignLeft, AlertCircle, Share2 } from 'lucide-react'
import { useProjectsQuery } from '../../hooks/useProjectsQuery'
import { useTaskMutations } from '../../hooks/useTaskMutations'
import type { Task } from '../../types/models'
import { ShareModal } from '../dashboard/ShareModal'
import { Portal } from '../Portal'
import clsx from 'clsx'
import { useTranslation } from '../../i18n'

interface TaskEditSheetProps {
  task: Task | null
  open: boolean
  onClose: () => void
}

const PRIORITY_OPTIONS = [
  { value: 1, label: 'P1', nameKey: 'core.priority.high',   color: 'text-danger bg-danger/10 border-danger/30' },
  { value: 2, label: 'P2', nameKey: 'core.priority.medium', color: 'text-warning bg-warning/10 border-warning/30' },
  { value: 3, label: 'P3', nameKey: 'core.priority.low',    color: 'text-info bg-info/10 border-info/30' },
  { value: 4, label: 'P4', nameKey: 'core.priority.none',   color: 'text-text-secondary bg-surface-2 border-border' },
]

export function TaskEditSheet({ task, open, onClose }: TaskEditSheetProps) {
  const { t } = useTranslation()
  const uid = useId()
  const { updateTask } = useTaskMutations(task?.date || '')
  const { data: projects = [] } = useProjectsQuery()

  const [title, setTitle] = useState('')
  const [priority, setPriority] = useState<number | null>(null)
  const [dueDate, setDueDate] = useState('')
  const [timeStart, setTimeStart] = useState('')
  const [timeEnd, setTimeEnd] = useState('')
  const [description, setDescription] = useState('')
  const [tagsInput, setTagsInput] = useState('')
  const [projectId, setProjectId] = useState('')
  const [shareOpen, setShareOpen] = useState(false)

  useEffect(() => {
    if (task) {
      setTitle(task.title || '')
      setPriority(task.priority || 4)
      setDueDate(task.due_date || '')
      setTimeStart(task.time_block_start || '')
      setTimeEnd(task.time_block_end || '')
      setDescription(task.description || '')
      
      const tagsList = Array.isArray(task.tags) 
        ? task.tags 
        : typeof task.tags === 'string'
          ? JSON.parse(task.tags)
          : []
      setTagsInput(tagsList.join(', '))
      
      setProjectId(task.project_id || '')
    }
  }, [task, open])

  if (!open || !task) return null

  const handleSave = async () => {
    if (!title.trim()) return

    const parsedTags = tagsInput
      .split(',')
      .map(t => t.trim())
      .filter(t => t.length > 0)

    const updates = {
      title: title.trim(),
      priority: priority === 4 ? null : priority,
      due_date: dueDate || null,
      time_block_start: timeStart || null,
      time_block_end: timeEnd || null,
      description: description.trim() || null,
      tags: parsedTags,
      project_id: projectId || null,
    }

    try {
      await updateTask.mutateAsync({ id: task.id, updates })
      onClose()
    } catch (err) {
      console.error('Failed to update task:', err)
    }
  }

  return (
    <Portal>
      <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center">
      {/* Backdrop */}
      <div className="absolute inset-0 bg-bg/80 backdrop-blur-sm" onClick={onClose} />

      {/* Sheet Content */}
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t('core.tasks.edit_details')}
        onKeyDown={e => { if (e.key === 'Escape') onClose() }}
        className="relative z-10 w-full sm:max-w-lg bg-surface border border-border rounded-t-2xl sm:rounded-2xl p-5 shadow-2xl max-h-[90dvh] overflow-y-auto sheet-enter"
        style={{ paddingBottom: 'max(1.25rem, env(safe-area-inset-bottom))' }}
      >
        <div className="w-10 h-1 rounded-full bg-border mx-auto mb-4 sm:hidden" />

        {/* Header */}
        <div className="flex items-center justify-between mb-4.5">
          <h3 className="text-base font-bold text-text flex items-center gap-2">
            {t('core.tasks.edit_details')}
          </h3>
          <button
            type="button"
            aria-label={t('common.close')}
            onClick={onClose}
            className="p-2 min-h-11 min-w-11 flex items-center justify-center rounded-lg text-text-muted hover:text-text hover:bg-surface-2 transition-colors focus-visible:outline-2 focus-visible:outline-accent"
          >
            <X size={16} />
          </button>
        </div>

        {/* Fields */}
        <div className="space-y-4 text-left">
          {/* Title */}
          <div>
            <label htmlFor="edit-task-title" className="block text-xs font-semibold text-text-muted uppercase tracking-wider mb-2">{t('core.tasks.title_label')}</label>
            <input
              id="edit-task-title"
              type="text"
              value={title}
              onChange={e => setTitle(e.target.value)}
              className="w-full bg-surface-2 border border-border rounded-xl px-4 py-2 text-sm text-text focus:border-accent outline-none font-medium"
              placeholder={t('core.tasks.title_placeholder')}
            />
          </div>

          {/* Description */}
          <div>
            <label htmlFor={`${uid}-description`} className="text-xs font-semibold text-text-muted uppercase tracking-wider mb-2 flex items-center gap-2">
              <AlignLeft size={12} /> {t('tasks.description')}
            </label>
            <textarea id={`${uid}-description`} 
              value={description} 
              onChange={e => setDescription(e.target.value)}
              className="w-full bg-surface-2 border border-border rounded-xl px-4 py-2 text-sm text-text focus:border-accent outline-none min-h-[80px]"
              placeholder={t('core.tasks.description_placeholder_long')}
            />
          </div>

          {/* Priority Options */}
          <div>
            <span id={`${uid}-priority`} className="text-xs font-semibold text-text-muted uppercase tracking-wider mb-2 flex items-center gap-2">
              <AlertCircle size={12} /> {t('tasks.priority')}
            </span>
            <div role="group" aria-labelledby={`${uid}-priority`} className="grid grid-cols-4 gap-2">
              {PRIORITY_OPTIONS.map(opt => (
                <button
                  key={opt.value}
                  type="button"
                  aria-pressed={priority === opt.value}
                  aria-label={t('core.common.priority_named', { level: opt.label, name: t(opt.nameKey) })}
                  onClick={() => setPriority(opt.value)}
                  className={clsx(
                    'py-2 border text-xs font-semibold rounded-xl transition-all',
                    priority === opt.value 
                      ? 'bg-accent/10 border-accent text-accent shadow-sm' 
                      : 'border-border text-text-muted hover:border-text-secondary hover:text-text'
                  )}
                >
                  {opt.label} ({t(opt.nameKey)})
                </button>
              ))}
            </div>
          </div>

          {/* Due date & Project */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor={`${uid}-due-date`} className="text-xs font-semibold text-text-muted uppercase tracking-wider mb-2 flex items-center gap-2">
                <Calendar size={12} /> {t('core.tasks.due_date_label')}
              </label>
              <input id={`${uid}-due-date`} 
                type="date" 
                value={dueDate} 
                onChange={e => setDueDate(e.target.value)}
                className="w-full bg-surface-2 border border-border rounded-xl px-4 py-2 text-xs text-text focus:border-accent outline-none"
              />
            </div>

            <div>
              <label htmlFor={`${uid}-project`} className="text-xs font-semibold text-text-muted uppercase tracking-wider mb-2 flex items-center gap-2">
                <Folder size={12} /> {t('core.tasks.project_label')}
              </label>
              <select id={`${uid}-project`}
                value={projectId}
                onChange={e => setProjectId(e.target.value)}
                className="w-full bg-surface-2 border border-border rounded-xl px-3 py-2 text-xs text-text focus:border-accent outline-none"
              >
                <option value="">{t('tasks.no_project')}</option>
                {projects.map(p => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Time block start/end */}
          <div>
            <span id={`${uid}-time-block`} className="text-xs font-semibold text-text-muted uppercase tracking-wider mb-2 flex items-center gap-2">
              <Clock size={12} /> {t('core.tasks.time_block_label')}
            </span>
            <div role="group" aria-labelledby={`${uid}-time-block`} className="flex items-center gap-3">
              <input
                aria-label={t('core.tasks.start_time_label')}
                type="time"
                value={timeStart}
                onChange={e => setTimeStart(e.target.value)}
                className="flex-1 bg-surface-2 border border-border rounded-xl px-4 py-2 text-xs text-text focus:border-accent outline-none"
              />
              <span className="text-text-muted text-xs font-semibold">{t('core.tasks.time_to')}</span>
              <input
                aria-label={t('core.tasks.end_time_label')}
                type="time"
                value={timeEnd}
                onChange={e => setTimeEnd(e.target.value)}
                className="flex-1 bg-surface-2 border border-border rounded-xl px-4 py-2 text-xs text-text focus:border-accent outline-none"
              />
            </div>
          </div>

          {/* Tags */}
          <div>
            <label htmlFor={`${uid}-tags`} className="text-xs font-semibold text-text-muted uppercase tracking-wider mb-2 flex items-center gap-2">
              <Tag size={12} /> {t('core.tasks.tags_label')}
            </label>
            <input id={`${uid}-tags`} 
              type="text" 
              value={tagsInput} 
              onChange={e => setTagsInput(e.target.value)}
              className="w-full bg-surface-2 border border-border rounded-xl px-4 py-2 text-xs text-text focus:border-accent outline-none"
              placeholder={t('core.tasks.tags_placeholder')}
            />
          </div>
        </div>

        {/* Share Button */}
        <div className="mt-4">
          <button 
            type="button"
            onClick={() => setShareOpen(true)}
            className="w-full py-2 bg-surface-2 border border-border text-text font-semibold rounded-xl text-xs hover:bg-surface-3 transition-colors flex items-center justify-center gap-2"
          >
            <Share2 size={13} /> {t('core.tasks.share')}
          </button>
        </div>

        {/* Buttons */}
        <div className="flex gap-3 mt-6">
          <button aria-label={t('common.cancel')} 
            onClick={onClose} 
            className="flex-1 py-3 bg-surface-2 text-text font-semibold rounded-xl text-xs hover:bg-surface-3 transition-colors"
          >
            {t('common.cancel')}
          </button>
          <button aria-label={t('core.common.save_changes')} 
            onClick={handleSave} 
            disabled={!title.trim()}
            className="flex-[2] py-3 bg-accent text-bg font-bold rounded-xl text-xs hover:bg-accent-dim transition-colors disabled:opacity-50"
          >
            {t('core.common.save_changes')}
          </button>
        </div>
      </div>

      <ShareModal
        isOpen={shareOpen}
        onClose={() => setShareOpen(false)}
        itemType="task"
        itemId={task.id}
        itemName={task.title}
      />
    </div>
    </Portal>
  )
}
