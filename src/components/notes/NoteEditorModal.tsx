import { useState, useEffect, useRef } from 'react'
import * as Dialog from '@radix-ui/react-dialog'
import { X, Maximize2, Minimize2, Plus, ListTodo, Lock, Edit3, History, Send } from 'lucide-react'
import { useNoteMutations } from '../../hooks/useNoteMutations'
import { useTaskMutations } from '../../hooks/useTaskMutations'
import { useAppStore } from '../../store/useAppStore'
import { getUserLocalDate } from '../../lib/dateUtils'
import type { Note } from '../../db/schema'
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
          title={linked ? `Open "${title}"` : `Note "${title}" not found`}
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
  const titleDraftKey = note ? `draft:note:${note.id}:title` : 'draft:note:none:title'
  const bodyDraftKey  = note ? `draft:note:${note.id}:body`  : 'draft:note:none:body'
  const [title, setTitle, clearTitleDraft, { isDirty: isTitleDirty }] = useDraft(
    titleDraftKey,
    note?.title ?? '',
    { enabled: draftEnabled, baseUpdatedAt: note?.updated_at }
  )
  const [body, setBody, clearBodyDraft, { isDirty: isBodyDirty }] = useDraft(
    bodyDraftKey,
    note ? stripTags(note.content || '') : '',
    { enabled: draftEnabled, baseUpdatedAt: note?.updated_at }
  )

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

  const buildContent = (b = body, t = tags) => applyTags(b, t)

  const handleSave = (b = body, t = tags, ttl = title) => {
    if (!note) return
    const isDirty = isTitleDirty || isBodyDirty || tagsDirty
    if (!isDirty) return

    // Explicit deletion safety (Phase 0.3):
    // If the original note had content and new body is empty, only save if explicitly dirtied
    const origText = note.content ? stripTags(note.content).trim() : ''
    if (origText.length > 0 && b.trim() === '' && !isBodyDirty) {
      return
    }

    const content = buildContent(b, t)
    if (ttl !== note.title || content !== note.content) {
      haptic('success')
      updateNote.mutate({
        id: note.id,
        updates: { title: ttl, content },
        baseUpdatedAt: baseUpdatedAtRef.current,
      })
      // Clear draft after a confirmed save
      clearTitleDraft()
      clearBodyDraft()
      setTagsDirty(false)
    }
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
    const finalTitle = taskTitleVal.trim() || 'New task'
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
            {isLocked ? (
              <span className="text-lg font-display text-text-muted flex items-center gap-2">
                <Lock size={16} /> Locked Note
              </span>
            ) : (
              <input
                type="text"
                value={title}
                onChange={e => setTitle(e.target.value)}
                onBlur={() => handleSave()}
                className="text-lg font-display text-text bg-transparent border-none focus:outline-none flex-1 min-w-0"
                placeholder="Note Title"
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
                    Done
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
                    <span>Edit</span>
                  </button>
                )
              )}
              {!isLocked && (
                <>
                  {note?.folder !== 'Journal' && (
                    <button
                      onClick={() => setShowShareModal(true)}
                      title="Send to a friend"
                      className="text-text-muted hover:text-accent p-1.5 rounded-lg hover:bg-surface-2 transition-colors"
                    >
                      <Send size={16} />
                    </button>
                  )}
                  {note?.id && (
                    <button
                      onClick={() => setShowHistoryModal(true)}
                      title="Version history"
                      className="text-text-muted hover:text-text p-1.5 rounded-lg hover:bg-surface-2 transition-colors"
                    >
                      <History size={17} />
                    </button>
                  )}
                  <button onClick={() => setFullscreen(!fullscreen)} className="text-text-muted hover:text-text hidden sm:block p-1.5">
                    {fullscreen ? <Minimize2 size={18} /> : <Maximize2 size={18} />}
                  </button>
                </>
              )}
              <button onClick={handleClose} className="text-text-muted hover:text-text p-1.5">
                <X size={20} />
              </button>
            </div>
          </div>

          {isLocked ? (
            <div className="flex-1 flex flex-col items-center justify-center gap-4 p-8 text-center">
              <div className="w-14 h-14 rounded-2xl bg-surface-2 border border-border flex items-center justify-center">
                <Lock size={22} className="text-text-muted" />
              </div>
              <p className="text-sm text-text-secondary">This note is protected with a PIN.</p>
              <button
                onClick={() => setShowUnlockModal(true)}
                className="px-5 py-2.5 bg-accent text-bg text-sm font-semibold rounded-xl hover:bg-accent-dim transition-colors"
              >
                Enter PIN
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
                  <span className="truncate max-w-[200px]">Added “{taskFeedback}” to Tasks</span>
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
                  placeholder="Start writing… Markdown supported. Type [[ to link a note."
                  className="flex-1 w-full bg-transparent p-6 text-text resize-none focus:outline-none font-body leading-relaxed"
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
                    <p className="text-text-muted italic select-none">Nothing written yet. Tap to start writing…</p>
                  )}
                </article>
              </div>
            )}
          </div>

          {/* Footer: word count + tags */}
          <div className="flex-shrink-0 border-t border-border px-4 py-2 bg-surface">
            <div className="flex items-center gap-3">
              {/* Word count */}
              <span className="text-[11px] text-text-muted flex-shrink-0 tabular-nums">
                {wordCount} {wordCount === 1 ? 'word' : 'words'} · {readTime} min read
              </span>
              <div className="w-px h-3 bg-border flex-shrink-0" />
              {/* Tags */}
              <div className="flex flex-wrap items-center gap-2 flex-1 min-w-0">
                {tags.map(tag => (
                  <span key={tag} className="flex items-center gap-1 px-2 py-0.5 bg-accent/10 text-accent text-xs rounded-full font-medium">
                    #{tag}
                    <button onClick={() => removeTag(tag)} className="text-accent/60 hover:text-danger transition-colors ml-0.5">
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
                    placeholder="Add tag…"
                    className="flex-1 bg-transparent text-xs text-text placeholder-text-muted focus:outline-none min-w-[60px]"
                  />
                  {tagInput.trim() && (
                    <button onClick={addTag} className="text-accent hover:text-accent-dim flex-shrink-0">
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
          noteTitle={note.title || 'Untitled'}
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
          open={showHistoryModal}
          noteId={note.id}
          noteTitle={note.title || 'Untitled'}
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
            <Dialog.Title className="text-base font-medium text-text">Create Task from Note</Dialog.Title>
            <Dialog.Close className="text-text-muted hover:text-text"><X size={18} /></Dialog.Close>
          </div>

          <div className="space-y-4">
            {/* No selection info tip */}
            {!hasSelection && (
              <div className="text-xs bg-accent/5 border border-accent/10 rounded-xl p-3 text-text-secondary leading-relaxed">
                💡 <strong>Tip:</strong> Select any text in the editor before clicking the task icon to automatically use that text as the task title.
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-text-muted mb-2 uppercase tracking-wider">
                Task Title
              </label>
              <input
                type="text"
                value={taskTitleVal}
                onChange={e => setTaskTitleVal(e.target.value)}
                className="selectable w-full bg-surface-2 border border-border rounded-xl px-3 py-2 text-sm text-text focus:border-accent focus:outline-none"
                placeholder="Task title..."
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-text-muted mb-2 uppercase tracking-wider">
                Task Date
              </label>
              <div className="space-y-2">
                <label className="flex items-center gap-3 p-3 bg-surface-2 hover:bg-surface-3 border border-border rounded-xl cursor-pointer transition-colors text-xs font-medium text-text">
                  <input
                    type="radio"
                    name="taskDateOption"
                    checked={taskDateOption === 'today'}
                    onChange={() => setTaskDateOption('today')}
                    className="text-accent focus:ring-accent"
                  />
                  <div>
                    <p>Today</p>
                    <p className="text-[10px] text-text-muted mt-0.5">{today}</p>
                  </div>
                </label>

                {note.date && note.date !== today && (
                  <label className="flex items-center gap-3 p-3 bg-surface-2 hover:bg-surface-3 border border-border rounded-xl cursor-pointer transition-colors text-xs font-medium text-text">
                    <input
                      type="radio"
                      name="taskDateOption"
                      checked={taskDateOption === 'note'}
                      onChange={() => setTaskDateOption('note')}
                      className="text-accent focus:ring-accent"
                    />
                    <div>
                      <p>Use Note Date</p>
                      <p className="text-[10px] text-text-muted mt-0.5">{note.date}</p>
                    </div>
                  </label>
                )}

                <div className="flex flex-col gap-2 p-3 bg-surface-2 border border-border rounded-xl">
                  <label className="flex items-center gap-3 cursor-pointer text-xs font-medium text-text">
                    <input
                      type="radio"
                      name="taskDateOption"
                      checked={taskDateOption === 'custom'}
                      onChange={() => setTaskDateOption('custom')}
                      className="text-accent focus:ring-accent"
                    />
                    <span>Custom Date</span>
                  </label>
                  {taskDateOption === 'custom' && (
                    <input
                      type="date"
                      value={customDateVal}
                      onChange={e => setCustomDateVal(e.target.value)}
                      className="selectable mt-1 w-full bg-surface border border-border rounded-lg px-3 py-2 text-xs text-text focus:border-accent focus:outline-none"
                    />
                  )}
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={handleSubmitTask}
              className="w-full py-3 bg-accent text-bg font-semibold rounded-xl hover:bg-accent-dim transition-colors"
            >
              Create Task
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>

    {showShareModal && note && (
      <ShareWithFriendModal
        open={showShareModal}
        attachment={createNoteAttachment(note)}
        attachmentTitle={note.title || 'Untitled Note'}
        onClose={() => setShowShareModal(false)}
      />
    )}
  </>
  )
}
