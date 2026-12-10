import { useId, useState, useEffect, useRef } from 'react'
import * as Dialog from '@radix-ui/react-dialog'
import { X, Maximize2, Minimize2, Plus, ListTodo, Lock, Edit3, History, Send } from 'lucide-react'
import { useNoteMutations } from '../../hooks/useNoteMutations'
import { useTaskMutations } from '../../hooks/useTaskMutations'
import { useAppStore } from '../../store/useAppStore'
import { getUserLocalDate } from '../../lib/dateUtils'
import type { Note } from '../../types/models'
import { extractTags, stripTags, applyTags, cleanTaskTitle } from '../../lib/noteTagUtils'
import { useNotesQuery } from '../../hooks/useNotesQuery'
import { RichTextToolbar } from './RichTextToolbar'
import { NoteLinkAutocomplete } from './NoteLinkAutocomplete'
import { NotePinUnlockModal } from './NotePinModal'
import { NoteVersionHistoryModal } from './NoteVersionHistoryModal'
import { ShareWithFriendModal } from '../messages/ShareWithFriendModal'
import { createNoteAttachment } from '../../lib/attachmentUtils'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { haptic } from '../../lib/haptic'
import { checklistMarkdownComponents } from '../../lib/markdownChecklist'
import { useDraft } from '../../hooks/useDraft'
import { useTranslation } from '../../i18n'

function computeWordCount(text: string) {
  const t = text.trim()
  if (!t) return 0
  return t.split(/\s+/).filter(Boolean).length
}

// Custom renderer: replace [[title]] with linked spans in preview + interactive checklists
export function NoteLinkedMarkdown({
  body,
  notes,
  onOpenNote,
  onBodyChange,
}: {
  body: string
  notes: Note[]
  onOpenNote: (id: string) => void
  onBodyChange?: (next: string) => void
}) {
  const { t } = useTranslation()
  // Replace [[Note Title]] with a placeholder element hint
  const jsxParts = body.split(/(\[\[.*?\]\])/g).map((part, i) => {
    const m = part.match(/^\[\[(.*?)\]\]$/)
    if (m) {
      const title = m[1]
      const linked = notes.find(n => n.title === title)
      return (
        <button
          key={i}
          onClick={() => linked && onOpenNote(linked.id)}
          title={linked ? t('core.notes.open_named', { title }) : t('core.notes.not_found_named', { title })}
          className={`text-accent underline underline-offset-2 hover:text-accent/80 transition-colors ${!linked ? 'opacity-50' : ''}`}
        >
          {title}
        </button>
      )
    }
    return (
      <ReactMarkdown
        key={i}
        remarkPlugins={[remarkGfm]}
        components={onBodyChange ? checklistMarkdownComponents(body, onBodyChange) : undefined}
      >
        {part}
      </ReactMarkdown>
    )
  })

  return <>{jsxParts}</>
}

export function NoteEditorModal({
  note,
  open,
  onOpenChange,
  onOpenNote,
  isUnlocked: isUnlockedProp = false,
  onUnlock,
}: {
  note: Note | null
  open: boolean
  onOpenChange: (open: boolean) => void
  onOpenNote?: (id: string) => void
  isUnlocked?: boolean
  onUnlock?: (id: string) => void
}) {
  const { t, formatDate } = useTranslation()
  const uid = useId()
  const [tags, setTags]         = useState<string[]>([])
  const [tagsDirty, setTagsDirty] = useState(false)
  const [tagInput, setTagInput] = useState('')
  const [isEditing, setIsEditing] = useState(false)
  const [fullscreen, setFullscreen] = useState(false)
  const { updateNote } = useNoteMutations()
  const { data: allNotes = [] } = useNotesQuery()
  const { timezone } = useAppStore()
  const today = getUserLocalDate(timezone)
  const { addTask } = useTaskMutations(today)
  const [taskFeedback, setTaskFeedback] = useState<string | null>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)

  const [isTaskModalOpen, setIsTaskModalOpen] = useState(false)
  const [taskTitleVal, setTaskTitleVal] = useState('')
  const [taskDateOption, setTaskDateOption] = useState<'today' | 'note' | 'custom'>('today')
  const [customDateVal, setCustomDateVal] = useState(today)
  const [hasSelection, setHasSelection] = useState(false)

  // ── PIN lock gate ── defense in depth
  const [localUnlocked, setLocalUnlocked] = useState(false)
  const [showUnlockModal, setShowUnlockModal] = useState(false)
  const [showHistoryModal, setShowHistoryModal] = useState(false)
  const [showShareModal, setShowShareModal] = useState(false)
  const isUnlocked = isUnlockedProp || localUnlocked
  const isLocked = !!note?.pin_hash && !isUnlocked

  // A2 / Phase 0.3: persist unsaved edits across force-quit / WebView reclaim.
  // Draft is disabled for locked notes (content must not leak to localStorage).
  const draftEnabled = !!note && open && !isLocked
  const baseUpdatedAtRef = useRef<string | null>(note?.updated_at ?? null)
  const lastTrackedNoteIdRef = useRef<string | null>(note?.id ?? null)
  // Drafts are scoped to the owning user so they can never surface in
  // another account on a shared device.
  const draftScope = note ? `${note.user_id}:${note.id}` : 'none'
  const titleDraftKey = `draft:note:${draftScope}:title`
  const bodyDraftKey  = `draft:note:${draftScope}:body`
  // The draft base version is captured when the note is opened and held
  // stable while editing: a remote update must not reset (discard) a dirty
  // local draft. The stale base makes the server produce a conflict copy
  // instead of silently overwriting either version.
  const [draftBase, setDraftBase] = useState<string | null>(note?.updated_at ?? null)
  useEffect(() => {
    if (note && note.id !== lastTrackedNoteIdRef.current) {
      setDraftBase(note.updated_at ?? null)
    }
  }, [note])
  const [title, setTitle, clearTitleDraft, { isDirty: isTitleDirty }] = useDraft(
    titleDraftKey,
    note?.title ?? '',
    { enabled: draftEnabled, baseUpdatedAt: draftBase }
  )
  const [body, setBody, clearBodyDraft, { isDirty: isBodyDirty }] = useDraft(
    bodyDraftKey,
    note ? stripTags(note.content || '') : '',
    { enabled: draftEnabled, baseUpdatedAt: draftBase }
  )
  const titleRef = useRef(title)
  const bodyRef = useRef(body)
  useEffect(() => { titleRef.current = title }, [title])
  useEffect(() => { bodyRef.current = body }, [body])
  const hasRemoteConflict =
    !!note && (isTitleDirty || isBodyDirty || tagsDirty) &&
    !!note.updated_at && !!draftBase &&
    note.updated_at !== draftBase

  useEffect(() => {
    if (!note) return
    if (note.id !== lastTrackedNoteIdRef.current) {
      lastTrackedNoteIdRef.current = note.id
      baseUpdatedAtRef.current = note.updated_at ?? null
    } else if (!isTitleDirty && !isBodyDirty && !tagsDirty && note.updated_at) {
      baseUpdatedAtRef.current = note.updated_at
    }
  }, [note, isTitleDirty, isBodyDirty, tagsDirty])

  useEffect(() => {
    if (open) {
      setLocalUnlocked(false)
      if (note && !isTitleDirty && !isBodyDirty && !tagsDirty) {
        baseUpdatedAtRef.current = note.updated_at ?? null
      }
    }
  }, [note?.id, open]) // eslint-disable-line react-hooks/exhaustive-deps

  const checkSelection = () => {
    const ta = textareaRef.current
    setHasSelection(!!ta && ta.selectionStart !== ta.selectionEnd)
  }

  useEffect(() => {
    if (note && open && !isLocked) {
      setTags(extractTags(note.content || ''))
      setTagsDirty(false)
      // Open rendered by default unless the note has no body text yet
      setIsEditing(!stripTags(note.content || '').trim())
    }
  }, [note?.id, open, isLocked]) // eslint-disable-line react-hooks/exhaustive-deps

  // Remote content update while the editor is clean: follow it. While tags
  // are dirty, keep the local tags (conflict state is surfaced instead).
  useEffect(() => {
    if (note && open && !isLocked && !tagsDirty) {
      setTags(extractTags(note.content || ''))
    }
  }, [note?.content, open, isLocked, tagsDirty]) // eslint-disable-line react-hooks/exhaustive-deps

  const buildContent = (b = body, t = tags) => applyTags(b, t)

  const handleSave = (b = body, t = tags, ttl = title) => {
    if (!note) return
    const content = buildContent(b, t)
    // Dirtiness is judged from the values being saved, not from state flags
    // that may not have updated yet (tag/toolbar saves pass fresh values).
    const valuesChanged = ttl !== note.title || content !== (note.content || '')
    if (!valuesChanged && !isTitleDirty && !isBodyDirty && !tagsDirty) return

    // Explicit deletion safety (Phase 0.3):
    // If the original note had content and new body is empty, only save if explicitly dirtied
    const origText = note.content ? stripTags(note.content).trim() : ''
    if (origText.length > 0 && b.trim() === '' && !isBodyDirty && b === body) {
      return
    }
    if (!valuesChanged) return

    haptic('success')
    const savedTitle = ttl
    const savedBody = b
    updateNote.mutate(
      {
        id: note.id,
        updates: { title: ttl, content },
        baseUpdatedAt: baseUpdatedAtRef.current,
      },
      {
        onSuccess: () => {
          // Clear drafts only after the mutation succeeds, and only if the
          // user has not typed anything newer in the meantime.
          if (titleRef.current === savedTitle) clearTitleDraft()
          if (bodyRef.current === savedBody) clearBodyDraft()
          setTagsDirty(false)
        },
        // On error the draft stays in localStorage for recovery.
      }
    )
  }

  const handleClose = () => {
    handleSave()
    onOpenChange(false)
  }

  const addTag = () => {
    const val = tagInput.trim().toLowerCase().replace(/^#/, '')
    if (!val || tags.includes(val)) { setTagInput(''); return }
    haptic('light')
    const next = [...tags, val]
    setTags(next)
    setTagsDirty(true)
    setTagInput('')
    handleSave(body, next)
  }

  const removeTag = (tag: string) => {
    const next = tags.filter(t => t !== tag)
    setTags(next)
    setTagsDirty(true)
    handleSave(body, next)
  }

  const handleCreateTask = () => {
    const ta = textareaRef.current
    const selected = ta ? ta.value.slice(ta.selectionStart, ta.selectionEnd) : ''
    const defaultTitle = cleanTaskTitle(selected || title) || ''
    setTaskTitleVal(defaultTitle)
    setTaskDateOption('today')
    setCustomDateVal(today)
    setIsTaskModalOpen(true)
  }

  const handleSubmitTask = () => {
    const finalTitle = taskTitleVal.trim() || t('core.notes.new_task_fallback')
    let finalDate = today
    if (taskDateOption === 'note' && note?.date) {
      finalDate = note.date
    } else if (taskDateOption === 'custom') {
      finalDate = customDateVal
    }

    addTask.mutate({ title: finalTitle, date: finalDate })
    setTaskFeedback(finalTitle)
    setIsTaskModalOpen(false)
    setTimeout(() => setTaskFeedback(null), 2500)
  }

  const wordCount = computeWordCount(body)
  const readTime  = Math.max(1, Math.round(wordCount / 200))

  if (!note) return null

  return (
    <>
      <Dialog.Root open={open} onOpenChange={(val) => { if (!val) handleClose(); else onOpenChange(true) }}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-bg/90 backdrop-blur-sm" />
        <Dialog.Content className={`fixed z-50 bg-surface border border-border flex flex-col transition-all duration-300 ${
          fullscreen
            ? 'inset-0 sm:inset-4 sm:rounded-2xl'
            : 'bottom-0 left-0 right-0 top-16 rounded-t-2xl sm:inset-auto sm:left-1/2 sm:-translate-x-1/2 sm:top-1/2 sm:-translate-y-1/2 sm:w-full sm:max-w-3xl sm:h-[85vh] sm:rounded-2xl'
        }`}>

          {/* Header */}
          <div className="flex flex-shrink-0 items-center justify-between p-4 border-b border-border gap-3">
            {hasRemoteConflict && !isLocked && (
            <div className="flex-shrink-0 px-4 py-2 text-xs bg-accent/10 text-accent border-b border-border">
              This note changed elsewhere while you were editing. Your draft is
              kept; saving will preserve both versions.
            </div>
          )}

          {isLocked ? (
              <span className="text-lg font-display text-text-muted flex items-center gap-2">
                <Lock size={16} /> {t('core.notes.locked_note')}
              </span>
            ) : (
              <input
                type="text"
                value={title}
                onChange={e => setTitle(e.target.value)}
                onBlur={() => handleSave()}
                className="text-lg font-display text-text bg-transparent border-none flex-1 min-w-0"
                placeholder={t('core.notes.note_title_placeholder')}
              />
            )}
            <div className="flex items-center gap-2 flex-shrink-0">
              {!isLocked && (
                isEditing ? (
                  <button
                    onClick={() => {
                      handleSave()
                      setIsEditing(false)
                    }}
                    className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-accent/15 text-accent hover:bg-accent/25 transition-colors"
                  >
                    {t('common.done')}
                  </button>
                ) : (
                  <button
                    onClick={() => {
                      setIsEditing(true)
                      setTimeout(() => textareaRef.current?.focus(), 50)
                    }}
                    className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg text-text-secondary hover:text-text hover:bg-surface-2 transition-colors"
                  >
                    <Edit3 size={13} />
                    <span>{t('common.edit')}</span>
                  </button>
                )
              )}
              {!isLocked && (
                <>
                  {note?.folder !== 'Journal' && (
                    <button
                      onClick={() => setShowShareModal(true)}
                      title={t('core.notes.send_to_friend')} aria-label={t('core.notes.send_to_friend')}
                      className="text-text-muted hover:text-accent p-1.5 rounded-lg hover:bg-surface-2 transition-colors"
                    >
                      <Send size={16} />
                    </button>
                  )}
                  {note?.id && (
                    <button
                      onClick={() => setShowHistoryModal(true)}
                      title={t('core.notes.version_history')} aria-label={t('core.notes.version_history')}
                      className="text-text-muted hover:text-text p-1.5 rounded-lg hover:bg-surface-2 transition-colors"
                    >
                      <History size={17} />
                    </button>
                  )}
                  <button type="button" aria-pressed={fullscreen} aria-label={fullscreen ? t('core.notes.exit_fullscreen') : t('core.notes.fullscreen')} onClick={() => setFullscreen(!fullscreen)} className="text-text-muted hover:text-text hidden sm:flex min-h-11 min-w-11 items-center justify-center p-1.5 focus-visible:outline-2 focus-visible:outline-accent rounded-lg">
                    {fullscreen ? <Minimize2 size={18} /> : <Maximize2 size={18} />}
                  </button>
                </>
              )}
              <button type="button" aria-label={t('common.close')} onClick={handleClose} className="text-text-muted hover:text-text p-1.5 min-h-11 min-w-11 flex items-center justify-center focus-visible:outline-2 focus-visible:outline-accent rounded-lg">
                <X size={20} />
              </button>
            </div>
          </div>

          {hasRemoteConflict && !isLocked && (
            <div className="flex-shrink-0 px-4 py-2 text-xs bg-accent/10 text-accent border-b border-border">
              This note changed elsewhere while you were editing. Your draft is
              kept; saving will preserve both versions.
            </div>
          )}

          {isLocked ? (
            <div className="flex-1 flex flex-col items-center justify-center gap-4 p-8 text-center">
              <div className="w-14 h-14 rounded-2xl bg-surface-2 border border-border flex items-center justify-center">
                <Lock size={22} className="text-text-muted" />
              </div>
              <div className="space-y-1">
              <p className="text-sm text-text-secondary">{t('core.notes.protected_pin')}</p>
              <p className="text-xs text-text-muted max-w-sm">{t('core.notes.pin_casual_notice')}</p>
            </div>
              <button
                onClick={() => setShowUnlockModal(true)}
                className="px-5 py-2.5 bg-accent text-bg text-sm font-semibold rounded-xl hover:bg-accent-dim transition-colors"
              >
                {t('core.notes.enter_pin')}
              </button>
            </div>
          ) : (
          <>
          {/* Rich text toolbar (editing mode only) */}
          {isEditing && (
            <div className="relative">
              <RichTextToolbar
                textareaRef={textareaRef}
                body={body}
                onBodyChange={b => { setBody(b); handleSave(b) }}
                onCreateTask={handleCreateTask}
              />
              {taskFeedback && (
                <div className="absolute top-full right-3 mt-2 z-10 flex items-center gap-2 px-3 py-2 bg-surface border border-accent/30 rounded-lg shadow-lg text-xs text-text animate-in fade-in slide-in-from-top-1 duration-150">
                  <ListTodo size={12} className="text-accent flex-shrink-0" />
                  <span role="status" className="truncate max-w-[200px]">{t('core.notes.added_to_tasks', { title: taskFeedback })}</span>
                </div>
              )}
            </div>
          )}

          {/* Note content: Editor or Rendered */}
          <div className="flex-1 overflow-hidden flex flex-col bg-bg/30 relative">
            {isEditing ? (
              <>
                <textarea
                  ref={textareaRef}
                  autoFocus
                  value={body}
                  onChange={e => setBody(e.target.value)}
                  onBlur={e => handleSave(e.target.value)}
                  onSelect={checkSelection}
                  onMouseUp={checkSelection}
                  onKeyUp={checkSelection}
                  placeholder={t('core.notes.body_placeholder')}
                  className="flex-1 w-full bg-transparent p-6 text-text resize-none font-body leading-relaxed"
                />
                <NoteLinkAutocomplete
                  textareaRef={textareaRef}
                  notes={allNotes as Note[]}
                  body={body}
                  onBodyChange={b => { setBody(b); handleSave(b) }}
                />
              </>
            ) : (
              <div
                className="flex-1 overflow-y-auto p-6 cursor-text"
                onClick={e => {
                  const target = e.target as HTMLElement
                  if (target.closest('input[type="checkbox"], a, button')) return
                  setIsEditing(true)
                  setTimeout(() => textareaRef.current?.focus(), 50)
                }}
              >
                <article className="prose prose-invert prose-p:text-text-secondary prose-headings:text-text max-w-none">
                  {body.trim() ? (
                    <NoteLinkedMarkdown
                      body={body}
                      notes={allNotes as Note[]}
                      onOpenNote={id => { onOpenNote?.(id); onOpenChange(false) }}
                      onBodyChange={b => { setBody(b); handleSave(b) }}
                    />
                  ) : (
                    <p className="text-text-muted italic select-none">{t('core.notes.empty_tap')}</p>
                  )}
                </article>
              </div>
            )}
          </div>

          {/* Footer: word count + tags */}
          <div className="flex-shrink-0 border-t border-border px-4 py-2 bg-surface">
            <div className="flex items-center gap-3">
              {/* Word count */}
              <span className="text-xs text-text-muted flex-shrink-0 tabular-nums">
                {t('core.notes.word_read_time', { words: t('core.common.word_count', { count: wordCount }), readTime: t('core.common.min_read', { count: readTime }) })}
              </span>
              <div className="w-px h-3 bg-border flex-shrink-0" />
              {/* Tags */}
              <div className="flex flex-wrap items-center gap-2 flex-1 min-w-0">
                {tags.map(tag => (
                  <span key={tag} className="flex items-center gap-1 px-2 py-0.5 bg-accent/10 text-accent text-xs rounded-full font-medium">
                    #{tag}
                    <button type="button" aria-label={t('core.notes.remove_tag', { tag })} onClick={() => removeTag(tag)} className="text-accent/60 hover:text-danger transition-colors ml-0.5 min-h-11 min-w-11 flex items-center justify-center focus-visible:outline-2 focus-visible:outline-accent rounded-full">
                      <X size={10} />
                    </button>
                  </span>
                ))}
                <div className="flex items-center gap-1 flex-1 min-w-[80px]">
                  <input
                    type="text"
                    value={tagInput}
                    onChange={e => setTagInput(e.target.value)}
                    onKeyDown={e => { if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); addTag() } }}
                    placeholder={t('core.notes.add_tag_placeholder')}
                    className="flex-1 bg-transparent text-xs text-text placeholder-text-muted min-w-[60px]"
                  />
                  {tagInput.trim() && (
                    <button type="button" aria-label={t('core.notes.add_tag')} onClick={addTag} className="text-accent hover:text-accent-dim flex-shrink-0 min-h-11 min-w-11 flex items-center justify-center focus-visible:outline-2 focus-visible:outline-accent rounded-lg">
                      <Plus size={14} />
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
          </>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>

    {note && (
      <>
        <NotePinUnlockModal
          open={showUnlockModal}
          noteTitle={note.title || t('core.common.untitled')}
          pinHash={note.pin_hash || ''}
          onUnlocked={() => {
            setShowUnlockModal(false)
            setLocalUnlocked(true)
            if (note) onUnlock?.(note.id)
            haptic('success')
          }}
          onClose={() => setShowUnlockModal(false)}
        />
        <NoteVersionHistoryModal
          open={showHistoryModal && !isLocked}
          noteId={note.id}
          noteTitle={note.title || t('core.common.untitled')}
          onClose={() => setShowHistoryModal(false)}
          onRestore={(ver) => {
            setTitle(ver.title)
            setBody(ver.content)
            setIsEditing(true)
            haptic('success')
          }}
        />
      </>
    )}

    <Dialog.Root open={isTaskModalOpen} onOpenChange={setIsTaskModalOpen}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-bg/85 backdrop-blur-sm" />
        <Dialog.Content
          className="fixed bottom-0 left-0 right-0 z-50 bg-surface border-t border-border rounded-t-2xl p-5 shadow-2xl sm:inset-auto sm:left-1/2 sm:-translate-x-1/2 sm:top-1/2 sm:-translate-y-1/2 sm:w-full sm:max-w-md sm:rounded-2xl sm:border animate-in fade-in duration-200"
          style={{ paddingBottom: 'max(1.25rem, env(safe-area-inset-bottom))' }}
        >
          <div className="w-10 h-1 rounded-full bg-border mx-auto mb-4 sm:hidden" />
          <div className="flex items-center justify-between mb-4">
            <Dialog.Title className="text-base font-medium text-text">{t('core.notes.create_task_from_note')}</Dialog.Title>
            <Dialog.Close aria-label={t('common.close')} className="text-text-muted hover:text-text min-h-11 min-w-11 flex items-center justify-center focus-visible:outline-2 focus-visible:outline-accent rounded-lg"><X size={18} /></Dialog.Close>
          </div>

          <div className="space-y-4">
            {/* No selection info tip */}
            {!hasSelection && (
              <div className="text-xs bg-accent/5 border border-accent/10 rounded-xl p-3 text-text-secondary leading-relaxed">
                💡 {t('core.notes.task_tip')}
              </div>
            )}

            <div>
              <label htmlFor={`${uid}-task-title`} className="block text-xs font-semibold text-text-muted mb-2 uppercase tracking-wider">
                {t('core.recurrence.task_title')}
              </label>
              <input id={`${uid}-task-title`}
                type="text"
                value={taskTitleVal}
                onChange={e => setTaskTitleVal(e.target.value)}
                className="selectable w-full bg-surface-2 border border-border rounded-xl px-3 py-2 text-sm text-text focus:border-accent"
                placeholder={t('core.notes.task_title_placeholder')}
              />
            </div>

            <div>
              <span id={`${uid}-task-date`} className="block text-xs font-semibold text-text-muted mb-2 uppercase tracking-wider">
                {t('core.notes.task_date')}
              </span>
              <div role="group" aria-labelledby={`${uid}-task-date`} className="space-y-2">
                <label htmlFor={`${uid}-task-date-today`} className="flex items-center gap-3 p-3 bg-surface-2 hover:bg-surface-3 border border-border rounded-xl cursor-pointer transition-colors text-xs font-medium text-text">
                  <input id={`${uid}-task-date-today`}
                    type="radio"
                    name="taskDateOption"
                    checked={taskDateOption === 'today'}
                    onChange={() => setTaskDateOption('today')}
                    className="text-accent focus:ring-accent"
                  />
                  <div>
                    <p>{t('common.today')}</p>
                    <p className="text-xs text-text-muted mt-0.5">{formatDate(new Date(today + 'T12:00:00'), { dateStyle: 'medium' })}</p>
                  </div>
                </label>

                {note.date && note.date !== today && (
                  <label htmlFor={`${uid}-task-date-note`} className="flex items-center gap-3 p-3 bg-surface-2 hover:bg-surface-3 border border-border rounded-xl cursor-pointer transition-colors text-xs font-medium text-text">
                    <input id={`${uid}-task-date-note`}
                      type="radio"
                      name="taskDateOption"
                      checked={taskDateOption === 'note'}
                      onChange={() => setTaskDateOption('note')}
                      className="text-accent focus:ring-accent"
                    />
                    <div>
                      <p>{t('core.notes.use_note_date')}</p>
                      <p className="text-xs text-text-muted mt-0.5">{formatDate(new Date(note.date + 'T12:00:00'), { dateStyle: 'medium' })}</p>
                    </div>
                  </label>
                )}

                <div className="flex flex-col gap-2 p-3 bg-surface-2 border border-border rounded-xl">
                  <label htmlFor={`${uid}-task-date-custom`} className="flex items-center gap-3 cursor-pointer text-xs font-medium text-text">
                    <input id={`${uid}-task-date-custom`}
                      type="radio"
                      name="taskDateOption"
                      checked={taskDateOption === 'custom'}
                      onChange={() => setTaskDateOption('custom')}
                      className="text-accent focus:ring-accent"
                    />
                    <span>{t('core.notes.custom_date')}</span>
                  </label>
                  {taskDateOption === 'custom' && (
                    <input
                      type="date"
                      value={customDateVal}
                      onChange={e => setCustomDateVal(e.target.value)}
                      className="selectable mt-1 w-full bg-surface border border-border rounded-lg px-3 py-2 text-xs text-text focus:border-accent"
                    />
                  )}
                </div>
              </div>
            </div>

            <button aria-label={t('core.inbox.create_task')}
              type="button"
              onClick={handleSubmitTask}
              className="w-full py-3 bg-accent text-bg font-semibold rounded-xl hover:bg-accent-dim transition-colors"
            >
              {t('core.inbox.create_task')}
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>

    {showShareModal && note && !isLocked && (
      <ShareWithFriendModal
        open={showShareModal}
        attachment={createNoteAttachment(note)}
        attachmentTitle={note.title || t('core.notes.untitled_note')}
        onClose={() => setShowShareModal(false)}
      />
    )}
  </>
  )
}
