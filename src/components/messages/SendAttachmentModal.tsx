import { useState } from 'react'
import { FileText, CheckSquare, Inbox, X, Search } from 'lucide-react'
import { useAuth } from '../../hooks/useAuth'
import { selectRows } from '../../lib/online'
import { useQuery } from '@tanstack/react-query'
import type { MessageAttachment, Note, Task, InboxItem } from '../../types/models'
import {
  createNoteAttachment,
  createTaskAttachment,
  createInboxAttachment,
} from '../../lib/attachmentUtils'
import { useTranslation, foldForSearch } from '../../i18n'

interface Props {
  open: boolean
  onClose: () => void
  onSelectAttachment: (attachment: MessageAttachment) => void
}

type Category = 'notes' | 'tasks' | 'inbox'

export function SendAttachmentModal({ open, onClose, onSelectAttachment }: Props) {
  const { t, formatDate } = useTranslation()
  const { user } = useAuth()
  const [activeCategory, setActiveCategory] = useState<Category>('notes')
  const [search, setSearch] = useState('')
  const [attachError, setAttachError] = useState<string | null>(null)

  // Query notes (excluding PIN-locked and Journal folder by default per plan 3.1)
  const { data: notes = [] } = useQuery({
    queryKey: ['attachment_picker', 'notes', user?.id],
    enabled: open && activeCategory === 'notes' && !!user,
    queryFn: async () => {
      const all = await selectRows<Note>('notes', user!.id, q =>
        q.order('updated_at', { ascending: false }),
      )
      return all.filter(n => !n.pin_hash && n.folder !== 'Journal')
    },
  })

  // Query tasks
  const { data: tasks = [] } = useQuery({
    queryKey: ['attachment_picker', 'tasks', user?.id],
    enabled: open && activeCategory === 'tasks' && !!user,
    queryFn: async () => {
      const all = await selectRows<Task>('tasks', user!.id, q =>
        q.eq('completed', false).limit(50),
      )
      return all
    },
  })

  // Query inbox items
  const { data: inboxItems = [] } = useQuery({
    queryKey: ['attachment_picker', 'inbox', user?.id],
    enabled: open && activeCategory === 'inbox' && !!user,
    queryFn: async () => {
      const all = await selectRows<InboxItem>('inbox_items', user!.id, q =>
        q.eq('processed', false).limit(50),
      )
      return all.filter(i => !i.archived_at)
    },
  })

  if (!open) return null

  const handleSelectNote = (n: Note) => {
    try {
      const attachment = createNoteAttachment(n)
      onSelectAttachment(attachment)
      onClose()
    } catch (err: unknown) {
      console.error('[SendAttachment] Attach note error:', err)
      setAttachError(t('domains.messages.attachFailed'))
    }
  }

  const handleSelectTask = (task: Task) => {
    const attachment = createTaskAttachment(task)
    onSelectAttachment(attachment)
    onClose()
  }

  const handleSelectInbox = (i: InboxItem) => {
    const attachment = createInboxAttachment(i)
    onSelectAttachment(attachment)
    onClose()
  }

  const foldedSearch = foldForSearch(search)
  const filteredNotes = notes.filter(n =>
    foldForSearch(n.title).includes(foldedSearch)
  )
  const filteredTasks = tasks.filter(task =>
    foldForSearch(task.title).includes(foldedSearch)
  )
  const filteredInbox = inboxItems.filter(i =>
    foldForSearch(i.text).includes(foldedSearch)
  )
  const categoryLabel =
    activeCategory === 'notes'
      ? t('domains.messages.categoryNotes')
      : activeCategory === 'tasks'
        ? t('domains.messages.categoryTasks')
        : t('domains.messages.categoryInbox')

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-fade-in" onClick={onClose} onKeyDown={e => { if (e.key === 'Escape') onClose() }}>
      <div role="dialog" aria-modal="true" aria-label={t('domains.messages.attachTitle')} onClick={e => e.stopPropagation()} className="bg-surface border border-border rounded-3xl w-full max-w-md max-h-[80vh] flex flex-col shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-border">
          <h3 className="text-base font-semibold text-text">{t('domains.messages.attachTitle')}</h3>
          <button
            onClick={onClose}
            aria-label={t('common.close')}
            title={t('common.close')}
            className="p-1.5 min-w-11 min-h-11 flex items-center justify-center rounded-lg text-text-muted hover:text-text hover:bg-surface-2 transition-colors"
          >
            <X size={16} />
          </button>
        </div>

        {/* Category Pills */}
        <div className="flex items-center gap-2 p-3 border-b border-border bg-surface-2/40">
          <button
            aria-pressed={activeCategory === 'notes'} onClick={() => { setActiveCategory('notes'); setSearch(''); setAttachError(null) }}
            className={`flex-1 py-1.5 px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
              activeCategory === 'notes'
                ? 'bg-accent text-white shadow-xs'
                : 'bg-surface text-text-muted hover:text-text border border-border'
            }`}
          >
            <FileText size={13} />
            <span className="break-words">{t('domains.messages.categoryNotes')}</span>
          </button>

          <button
            aria-pressed={activeCategory === 'tasks'} onClick={() => { setActiveCategory('tasks'); setSearch(''); setAttachError(null) }}
            className={`flex-1 py-1.5 px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
              activeCategory === 'tasks'
                ? 'bg-accent text-white shadow-xs'
                : 'bg-surface text-text-muted hover:text-text border border-border'
            }`}
          >
            <CheckSquare size={13} />
            <span className="break-words">{t('domains.messages.categoryTasks')}</span>
          </button>

          <button
            aria-pressed={activeCategory === 'inbox'} onClick={() => { setActiveCategory('inbox'); setSearch(''); setAttachError(null) }}
            className={`flex-1 py-1.5 px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
              activeCategory === 'inbox'
                ? 'bg-accent text-white shadow-xs'
                : 'bg-surface text-text-muted hover:text-text border border-border'
            }`}
          >
            <Inbox size={13} />
            <span className="break-words">{t('domains.messages.categoryInbox')}</span>
          </button>
        </div>

        {/* Search Filter */}
        <div className="p-3 border-b border-border/60">
          <div className="relative">
            <Search size={14} className="absolute left-3 top-2.5 text-text-muted" />
            <input
              type="text"
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder={t('domains.messages.searchCategory', { category: categoryLabel })} aria-label={t('domains.messages.searchCategory', { category: categoryLabel })}
              className="w-full bg-surface-2 border border-border rounded-xl pl-8 pr-3 py-1.5 text-xs text-text placeholder:text-text-muted focus:border-accent"
            />
          </div>
        </div>

        {attachError && (
          <div role="alert" className="mx-3 mt-3 p-3 bg-danger/10 border border-danger/30 rounded-xl text-xs text-danger">
            {attachError}
          </div>
        )}

        {/* Items List */}
        <div className="flex-1 overflow-y-auto p-3 space-y-1.5">
          {activeCategory === 'notes' && (
            filteredNotes.length === 0 ? (
              <div className="p-8 text-center text-xs text-text-muted">{t('domains.messages.noNotesFound')}</div>
            ) : (
              filteredNotes.map(n => (
                <button
                  key={n.id}
                  onClick={() => handleSelectNote(n)}
                  className="w-full p-3 rounded-2xl bg-surface border border-border hover:border-accent/60 hover:bg-surface-2 text-left transition-all flex flex-col gap-1"
                >
                  <span className="text-xs font-semibold text-text truncate">{n.title || t('domains.messages.untitled')}</span>
                  <span className="text-xs text-text-muted line-clamp-1">
                    {n.content?.replace(/<[^>]*>/g, '').trim() || t('domains.messages.emptyNote')}
                  </span>
                </button>
              ))
            )
          )}

          {activeCategory === 'tasks' && (
            filteredTasks.length === 0 ? (
              <div className="p-8 text-center text-xs text-text-muted">{t('domains.messages.noTasksFound')}</div>
            ) : (
              filteredTasks.map(task => (
                <button
                  key={task.id}
                  onClick={() => handleSelectTask(task)}
                  className="w-full p-3 rounded-2xl bg-surface border border-border hover:border-accent/60 hover:bg-surface-2 text-left transition-all flex items-center justify-between gap-2"
                >
                  <span className="text-xs font-medium text-text truncate">{task.title}</span>
                  {task.due_date && <span className="text-xs text-text-muted flex-shrink-0">{formatDate(task.due_date, { dateStyle: 'medium' })}</span>}
                </button>
              ))
            )
          )}

          {activeCategory === 'inbox' && (
            filteredInbox.length === 0 ? (
              <div className="p-8 text-center text-xs text-text-muted">{t('domains.messages.noInboxFound')}</div>
            ) : (
              filteredInbox.map(i => (
                <button
                  key={i.id}
                  onClick={() => handleSelectInbox(i)}
                  className="w-full p-3 rounded-2xl bg-surface border border-border hover:border-accent/60 hover:bg-surface-2 text-left transition-all flex flex-col gap-1"
                >
                  <span className="text-xs font-medium text-text truncate">{i.text}</span>
                  <span className="text-xs text-text-muted uppercase tracking-wider">{t(`domains.messages.inboxTypes.${i.type}`, i.type)}</span>
                </button>
              ))
            )
          )}
        </div>
      </div>
    </div>
  )
}
