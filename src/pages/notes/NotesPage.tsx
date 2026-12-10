import { useState, useEffect, useRef, useMemo } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useNotesQuery } from '../../hooks/useNotesQuery'
import { useNoteMutations } from '../../hooks/useNoteMutations'
import { useTaskMutations } from '../../hooks/useTaskMutations'
import { useAppStore } from '../../store/useAppStore'
import { useContextualAdd } from '../../hooks/useContextualAdd'
import { getUserLocalDate } from '../../lib/dateUtils'
import { useScrollToHighlight } from '../../hooks/useScrollToHighlight'
import { NoteCard } from '../../components/notes/NoteCard'
import { NoteEditorModal } from '../../components/notes/NoteEditorModal'
import { RichTextToolbar } from '../../components/notes/RichTextToolbar'
import { NoteLinkAutocomplete } from '../../components/notes/NoteLinkAutocomplete'
import { TemplatePicker } from '../../components/notes/TemplatePicker'
import { EmptyState } from '../../components/EmptyState'
import { NoteCardSkeleton } from '../../components/Skeleton'
import { extractTags, stripTags, applyTags, collectAllTags, cleanTaskTitle } from '../../lib/noteTagUtils'
import { SheetSelect } from '../../components/SheetSelect'
import {
  FileText, Plus, Search, X, Edit3,
  FolderOpen, FolderPlus,
  Folder, Pin, BookText, LayoutTemplate, FolderTree, ListTodo,
  Maximize2, Minimize2, Lock, Unlock, Flame, AlertTriangle, History,
} from 'lucide-react'
import type { Note } from '../../types/models'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import clsx from 'clsx'
import { NotePinUnlockModal } from '../../components/notes/NotePinModal'
import { WritingGoalModal } from '../../components/notes/WritingGoalModal'
import { NoteVersionHistoryModal } from '../../components/notes/NoteVersionHistoryModal'
import { checklistMarkdownComponents } from '../../lib/markdownChecklist'
import { haptic } from '../../lib/haptic'
import { useTranslation, matchesSearch, compareLocalized } from '../../i18n'
import { useAuth } from '../../hooks/useAuth'

// ── Constants ────────────────────────────────────────────────────────────────
const SYSTEM_FOLDERS = ['All', 'Pinned', 'Journal', 'Templates']
const FOLDERS_KEY    = 'life-os-note-folders'
const NOTES_GOAL_KEY = 'life-os-notes-monthly-goal'
const SORT_LABEL_KEYS: Record<string, string> = {
  updated:  'core.notes.sort_updated',
  created:  'core.notes.sort_created',
  alpha:    'core.notes.sort_alpha',
  words:    'core.notes.sort_words',
}

function computeWordCount(text: string) {
  const t = text.trim()
  if (!t) return 0
  return t.split(/\s+/).filter(Boolean).length
}

// ── Desktop inline editor ─────────────────────────────────────────────────────
function DesktopNoteEditor({
  note,
  allNotes,
  onOpenNote,
  isFocusMode,
  onToggleFocusMode,
  isLocked,
  onUnlock,
}: {
  note: Note
  allNotes: Note[]
  onOpenNote: (id: string) => void
  isFocusMode: boolean
  onToggleFocusMode: () => void
  isLocked?: boolean
  onUnlock?: () => void
}) {
  const { t } = useTranslation()
  const [title, setTitle]       = useState(note.title)
  const [body, setBody]         = useState(stripTags(note.content || ''))
  const [tags, setTags]         = useState<string[]>(extractTags(note.content || ''))
  const [tagInput, setTagInput] = useState('')
  // Apple Notes pattern: open rendered, tap body → edit mode, Done → rendered
  const [isEditing, setIsEditing] = useState(() => !stripTags(note.content || '').trim())
  const [showUnlockModal, setShowUnlockModal] = useState(false)
  const [isDirty, setIsDirty]   = useState(false)
  const [showConflict, setShowConflict] = useState(false)
  const lastLoadedUpdatedAtRef  = useRef(note.updated_at)
  const lastLoadedIdRef         = useRef(note.id)
  const { updateNote } = useNoteMutations()
  const { timezone } = useAppStore()
  const today = getUserLocalDate(timezone)
  const { addTask } = useTaskMutations(today)
  const [taskFeedback, setTaskFeedback] = useState<string | null>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const [showHistoryModal, setShowHistoryModal] = useState(false)

  // Focus mode keyboard shortcut — Cmd/Ctrl+Shift+F toggles distraction-free writing
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === 'f') {
        e.preventDefault()
        onToggleFocusMode()
      }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [onToggleFocusMode])

  // Phase 0.4: Re-seed from note when note.updated_at changes and editor is not dirty.
  // If dirty and incoming updated_at is newer, show conflict banner instead of auto-saving.
  useEffect(() => {
    if (note.id !== lastLoadedIdRef.current) {
      lastLoadedIdRef.current = note.id
      lastLoadedUpdatedAtRef.current = note.updated_at
      setIsDirty(false)
      setShowConflict(false)
      const newBody = stripTags(note.content || '')
      setTitle(note.title)
      setBody(newBody)
      setTags(extractTags(note.content || ''))
      setIsEditing(!newBody.trim())
    } else if (note.updated_at !== lastLoadedUpdatedAtRef.current) {
      if (!isDirty) {
        lastLoadedUpdatedAtRef.current = note.updated_at
        const newBody = stripTags(note.content || '')
        setTitle(note.title)
        setBody(newBody)
        setTags(extractTags(note.content || ''))
      } else {
        setShowConflict(true)
      }
    }
  }, [note.id, note.updated_at, isDirty])

  if (isLocked) {
    return (
      <div className="flex flex-col items-center justify-center bg-surface border border-border rounded-2xl text-center p-12 space-y-4" style={{ minHeight: '60vh' }}>
        <div className="w-14 h-14 rounded-2xl bg-accent/15 text-accent flex items-center justify-center">
          <Lock size={26} />
        </div>
        <div>
          <h2 className="text-base font-semibold text-text">{note.title}</h2>
          <p className="text-xs text-text-muted mt-1">{t('core.notes.protected_pin')}</p>
          <p className="text-xs text-text-muted mt-1 max-w-sm">{t('core.notes.pin_casual_notice')}</p>
        </div>
        <button
          onClick={() => setShowUnlockModal(true)}
          className="px-5 py-2.5 rounded-xl bg-accent text-white hover:bg-accent/90 text-xs font-semibold flex items-center gap-2 transition-colors shadow-sm"
        >
          <Unlock size={14} /> {t('core.notes.unlock_note')}
        </button>
        <NotePinUnlockModal
          open={showUnlockModal}
          noteTitle={note.title}
          pinHash={(note as any).pin_hash ?? ''}
          onUnlocked={() => {
            setShowUnlockModal(false)
            onUnlock?.()
          }}
          onClose={() => setShowUnlockModal(false)}
        />
      </div>
    )
  }

  const save = (b = body, t = tags, ttl = title) => {
    if (showConflict) return
    const content = applyTags(b, t)
    if (ttl !== note.title || content !== note.content) {
      updateNote.mutate({
        id: note.id,
        updates: { title: ttl, content },
        baseUpdatedAt: lastLoadedUpdatedAtRef.current,
      })
      setIsDirty(false)
    }
  }

  const addTag = () => {
    const val = tagInput.trim().toLowerCase().replace(/^#/, '')
    if (!val || tags.includes(val)) { setTagInput(''); return }
    const next = [...tags, val]
    setTags(next)
    setIsDirty(true)
    setTagInput('')
    save(body, next)
  }

  const removeTag = (tag: string) => {
    const next = tags.filter(t => t !== tag)
    setTags(next)
    setIsDirty(true)
    save(body, next)
  }

  const handleCreateTask = () => {
    const ta = textareaRef.current
    const selected = ta ? ta.value.slice(ta.selectionStart, ta.selectionEnd) : ''
    const taskTitle = cleanTaskTitle(selected || title) || t('core.notes.new_task_fallback')
    addTask.mutate({ title: taskTitle, date: today })
    setTaskFeedback(taskTitle)
    setTimeout(() => setTaskFeedback(null), 2500)
  }

  const wordCount = computeWordCount(body)
  const readTime  = Math.max(1, Math.round(wordCount / 200))

  // Preview: render [[Note Title]] as clickable buttons
  const renderPreviewParts = (text: string) =>
    text.split(/(\[\[.*?\]\])/g).map((part, i) => {
      const m = part.match(/^\[\[(.*?)\]\]$/)
      if (m) {
        const title = m[1]
        const linked = allNotes.find(n => n.title === title)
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
          components={checklistMarkdownComponents(body, next => {
            setBody(next)
            save(next)
          })}
        >
          {part}
        </ReactMarkdown>
      )
    })

  return (
    <div className="flex flex-col bg-surface border border-border rounded-2xl overflow-hidden" style={{ minHeight: '60vh' }}>
      {/* Title + action buttons */}
      <div className="flex items-center gap-3 px-5 py-3 border-b border-border flex-shrink-0">
        <input
          type="text"
          value={title}
          onChange={e => { setTitle(e.target.value); setIsDirty(true) }}
          onBlur={() => save()}
          className="text-lg font-display text-text bg-transparent border-none flex-1 min-w-0"
          placeholder={t('core.notes.note_title_placeholder')}
        />
        <div className="flex items-center gap-2 flex-shrink-0">
          {isEditing ? (
            <button
              onClick={() => { save(); setIsEditing(false) }}
              className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-accent/15 text-accent hover:bg-accent/25 transition-colors"
            >
              {t('common.done')}
            </button>
          ) : (
            <button
              onClick={() => { setIsEditing(true); setTimeout(() => textareaRef.current?.focus(), 50) }}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg text-text-secondary hover:text-text hover:bg-surface-2 transition-colors"
            >
              <Edit3 size={13} /> {t('common.edit')}
            </button>
          )}
          <button
            onClick={() => setShowHistoryModal(true)}
            title={t('core.notes.version_history')} aria-label={t('core.notes.version_history')}
            className="w-7 h-7 flex items-center justify-center rounded-lg hover:bg-surface-2 text-text-muted hover:text-text transition-colors"
          >
            <History size={15} />
          </button>
          <button
            onClick={onToggleFocusMode}
            title={isFocusMode ? t('core.notes.exit_focus_mode') : t('core.notes.focus_mode')} aria-label={isFocusMode ? t('core.notes.exit_focus_mode') : t('core.notes.focus_mode')} aria-pressed={isFocusMode}
            className="w-7 h-7 flex items-center justify-center rounded-lg hover:bg-surface-2 text-text-muted hover:text-text transition-colors"
          >
            {isFocusMode ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
          </button>
        </div>
      </div>

      {/* Phase 0.4: Conflict banner when changed on another device */}
      {showConflict && (
        <div className="flex items-center justify-between px-5 py-2.5 bg-warning/15 border-b border-warning/30 text-xs animate-in fade-in duration-150">
          <div className="flex items-center gap-2 text-text font-medium">
            <AlertTriangle size={14} className="text-warning flex-shrink-0" />
            <span role="alert">{t('core.notes.conflict')}</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                lastLoadedUpdatedAtRef.current = note.updated_at
                setShowConflict(false)
                save(body, tags, title)
              }}
              className="px-2.5 py-1 bg-surface border border-border rounded-lg text-text font-semibold hover:bg-surface-2 transition-colors cursor-pointer"
            >
              {t('core.notes.keep_mine')}
            </button>
            <button
              type="button"
              onClick={() => {
                lastLoadedUpdatedAtRef.current = note.updated_at
                setShowConflict(false)
                setIsDirty(false)
                const newBody = stripTags(note.content || '')
                setTitle(note.title)
                setBody(newBody)
                setTags(extractTags(note.content || ''))
              }}
              className="px-2.5 py-1 bg-accent text-white rounded-lg font-semibold hover:bg-accent/90 transition-colors cursor-pointer"
            >
              {t('core.notes.load_theirs')}
            </button>
          </div>
        </div>
      )}

      {/* Rich text toolbar — only visible while editing */}
      {isEditing && (
        <div className="relative">
          <RichTextToolbar
            textareaRef={textareaRef}
            body={body}
            onBodyChange={b => { setBody(b); save(b) }}
            onCreateTask={handleCreateTask}
          />
          {taskFeedback && (
            <div className="absolute top-full right-3 mt-2 z-10 flex items-center gap-2 px-3 py-2 bg-surface border border-accent/30 rounded-lg shadow-lg text-xs text-text animate-in fade-in slide-in-from-top-1 duration-150">
              <ListTodo size={12} className="text-accent flex-shrink-0" />
              <span role="status" className="truncate max-w-[220px]">{t('core.notes.added_to_tasks', { title: taskFeedback })}</span>
            </div>
          )}
        </div>
      )}

      {/* Body: rendered (tap to edit) or textarea */}
      <div className="flex-1 overflow-hidden flex flex-col bg-bg/20 relative">
        {isEditing ? (
          <>
            <textarea
              ref={textareaRef}
              autoFocus
              value={body}
              onChange={e => { setBody(e.target.value); setIsDirty(true) }}
              onBlur={e => save(e.target.value)}
              placeholder={t('core.notes.body_placeholder')}
              className="flex-1 w-full bg-transparent px-6 py-5 text-text resize-none font-body leading-relaxed"
              style={{ minHeight: '320px' }}
            />
            <NoteLinkAutocomplete
              textareaRef={textareaRef}
              notes={allNotes}
              body={body}
              onBodyChange={b => { setBody(b); save(b) }}
            />
          </>
        ) : (
          <div
            className="flex-1 overflow-y-auto px-6 py-5 cursor-text"
            onClick={e => {
              const target = e.target as HTMLElement
              if (target.closest('input[type="checkbox"], a, button')) return
              setIsEditing(true)
              setTimeout(() => textareaRef.current?.focus(), 50)
            }}
          >
            <article className="prose prose-invert prose-p:text-text-secondary prose-headings:text-text max-w-none">
              {body.trim() ? (
                // eslint-disable-next-line react-hooks/refs
                <>{renderPreviewParts(body)}</>
              ) : (
                <p className="text-text-muted italic select-none">{t('core.notes.empty_click')}</p>
              )}
            </article>
          </div>
        )}
      </div>

      {/* Footer: word count + tags */}
      <div className="flex-shrink-0 border-t border-border px-5 py-2 bg-surface">
        <div className="flex items-center gap-3">
          <span className="text-xs text-text-muted flex-shrink-0 tabular-nums">
            {t('core.notes.word_read_time', { words: t('core.common.word_count', { count: wordCount }), readTime: t('core.common.min_read', { count: readTime }) })}
          </span>
          <div className="w-px h-3 bg-border flex-shrink-0" />
          <div className="flex flex-wrap items-center gap-2 flex-1 min-w-0">
            {tags.map(tag => (
              <span key={tag} className="flex items-center gap-1 px-2 py-0.5 bg-accent/10 text-accent text-xs rounded-full font-medium">
                #{tag}
                <button type="button" aria-label={t('core.notes.remove_tag', { tag })} onClick={() => removeTag(tag)} className="text-accent/60 hover:text-danger transition-colors ml-0.5 min-h-11 min-w-11 flex items-center justify-center focus-visible:outline-2 focus-visible:outline-accent rounded-full">
                  <X size={10} />
                </button>
              </span>
            ))}
            <div className="flex items-center gap-1 flex-1 min-w-[100px]">
              <input
                type="text"
                value={tagInput}
                onChange={e => setTagInput(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); addTag() } }}
                placeholder={tags.length === 0 ? t('core.notes.add_tags_placeholder') : t('core.notes.add_tag_placeholder')}
                className="flex-1 bg-transparent text-xs text-text placeholder-text-muted"
              />
              {tagInput.trim() && (
                <button type="button" aria-label={t('core.notes.add_tag')} onClick={addTag} className="text-accent hover:text-accent-dim min-h-11 min-w-11 flex items-center justify-center focus-visible:outline-2 focus-visible:outline-accent rounded-lg">
                  <Plus size={14} />
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      <NoteVersionHistoryModal
        open={showHistoryModal}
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
    </div>
  )
}

function DesktopEditorPlaceholder() {
  const { t } = useTranslation()
  return (
    <div className="flex flex-col items-center justify-center bg-surface border border-dashed border-border rounded-2xl text-center p-12" style={{ minHeight: '60vh' }}>
      <FileText size={36} className="text-text-muted mb-3" />
      <p className="text-sm font-medium text-text-secondary">{t('core.notes.select_note')}</p>
      <p className="text-xs text-text-muted mt-1">{t('core.notes.select_note_hint')}</p>
    </div>
  )
}

export function NotesPage() {
  const { t, locale, formatNumber, formatPercent } = useTranslation()
  const { user } = useAuth()
  const foldersKey = `${FOLDERS_KEY}:${user?.id ?? 'anon'}`
  const notesGoalKey = `${NOTES_GOAL_KEY}:${user?.id ?? 'anon'}`
  const { data: notes = [], isLoading } = useNotesQuery()
  const { deleteNote } = useNoteMutations()
  const [searchParams] = useSearchParams()
  const highlight = searchParams.get('highlight')
  const folderParam = searchParams.get('folder')

  const [activeNoteId, setActiveNoteId]   = useState<string | null>(null)
  const [unlockedNoteIds, setUnlockedNoteIds] = useState<Set<string>>(new Set())
  const [modalOpen, setModalOpen]         = useState(false)
  const [templatePickerOpen, setTemplatePickerOpen] = useState(false)
  const [search, setSearch]               = useState('')
  const [activeTag, setActiveTag]         = useState<string | null>(null)
  const [activeFolder, setActiveFolder]   = useState(() => folderParam || 'All')
  const [sortBy, setSortBy]               = useState<'updated' | 'created' | 'alpha' | 'words'>('updated')
  const [customFolders, setCustomFolders] = useState<string[]>(() => {
    try { return JSON.parse(localStorage.getItem(foldersKey) ?? '[]') } catch { return [] }
  })
  const [newFolderInput, setNewFolderInput] = useState('')
  const [showNewFolder, setShowNewFolder]   = useState(false)
  const [folderSidebarOpen, setFolderSidebarOpen] = useState(true)
  const [isFocusMode, setIsFocusMode] = useState(false)
  const [monthlyGoal, setMonthlyGoal] = useState<number>(() => {
    try { return parseInt(localStorage.getItem(notesGoalKey) ?? '20') || 20 } catch { return 20 }
  })
  const [showGoalModal, setShowGoalModal] = useState(false)

  const activeNote = (notes as Note[]).find(n => n.id === activeNoteId) || null
  const allFolders = [...SYSTEM_FOLDERS, ...customFolders]

  // Tags from PIN-locked notes stay hidden until unlocked.
  const allTags = collectAllTags((notes as Note[]).filter(n => !(n as any).pin_hash || unlockedNoteIds.has(n.id)).map(n => n.content || ''))

  // Sync folder query param to active folder state
  useEffect(() => {
    if (folderParam && allFolders.includes(folderParam)) {
      setActiveFolder(folderParam)
    }
  }, [folderParam]) // eslint-disable-line react-hooks/exhaustive-deps

  // Deep link from search: open the highlighted note and clear filters that
  // could hide it from the list.
  useEffect(() => {
    if (!highlight || isLoading) return
    const note = (notes as Note[]).find(n => n.id === highlight)
    if (!note) return
    setActiveFolder('All')
    setSearch('')
    setActiveTag(null)
    setActiveNoteId(note.id)
    if (window.innerWidth < 1024) setModalOpen(true)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [highlight, isLoading, notes])

  useScrollToHighlight(highlight, !isLoading)

  // Journal folder summary statistics
  const journalStats = useMemo(() => {
    if (activeFolder !== 'Journal') return null
    const journalNotes = (notes as Note[]).filter(n => (n as any).folder === 'Journal')
    const now = new Date()
    const currentMonthPrefix = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
    const thisMonthNotes = journalNotes.filter(n => typeof (n as any).date === 'string' && (n as any).date.startsWith(currentMonthPrefix))
    const totalWords = journalNotes.reduce((acc, n) => acc + ((n as any).word_count ?? 0), 0)
    const avgWords = journalNotes.length > 0 ? Math.round(totalWords / journalNotes.length) : 0
    return {
      total: journalNotes.length,
      thisMonth: thisMonthNotes.length,
      avgWords,
    }
  }, [notes, activeFolder])

  // Monthly writing stats — for the Apple-vibe goal ring in the header
  const writingStats = useMemo(() => {
    const now = new Date()
    const currentMonthPrefix = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
    const allNotes = notes as Note[]
    // Count regular (non-template) notes created or updated this month
    const thisMonthNotes = allNotes.filter(n =>
      !(n as any).is_template &&
      (
        (typeof (n as any).created_at === 'string' && (n as any).created_at.startsWith(currentMonthPrefix)) ||
        (typeof n.updated_at === 'string' && n.updated_at.startsWith(currentMonthPrefix))
      )
    )
    // Writing streak: consecutive days with at least one note updated
    const daySet = new Set<string>()
    allNotes.forEach(n => {
      if (n.updated_at) daySet.add(n.updated_at.slice(0, 10))
    })
    let streak = 0
    const today = new Date()
    for (let i = 0; i < 365; i++) {
      const d = new Date(today)
      d.setDate(d.getDate() - i)
      const ds = d.toISOString().slice(0, 10)
      if (daySet.has(ds)) streak++
      else if (i > 0) break
    }
    return { thisMonth: thisMonthNotes.length, streak }
  }, [notes])

  const pct = Math.min(Math.round((writingStats.thisMonth / monthlyGoal) * 100), 100)
  const ringR = 20, ringStroke = 3
  const ringCirc = 2 * Math.PI * (ringR - ringStroke * 2)
  const ringOffset = ringCirc - (ringCirc * pct) / 100

  // Filtered + sorted
  const filtered = useMemo(() => {
    let list = notes as Note[]

    // Folder filter
    if (activeFolder === 'Pinned') {
      list = list.filter(n => (n as any).pinned)
    } else if (activeFolder === 'Templates') {
      list = list.filter(n => (n as any).is_template)
    } else if (activeFolder !== 'All') {
      list = list.filter(n => (n as any).folder === activeFolder)
    }

    // Search (accent-insensitive; locked notes match on title only)
    if (search.trim()) {
      list = list.filter(n =>
        matchesSearch(search, n.title) ||
        (!((n as any).pin_hash && !unlockedNoteIds.has(n.id)) && matchesSearch(search, n.content))
      )
    }

    // Tag filter
    if (activeTag) {
      list = list.filter(n => extractTags(n.content || '').includes(activeTag))
    }

    // Sort — pinned always first
    list = [...list].sort((a, b) => {
      const aPinned = (a as any).pinned ? 1 : 0
      const bPinned = (b as any).pinned ? 1 : 0
      if (bPinned !== aPinned) return bPinned - aPinned

      switch (sortBy) {
        case 'updated':  return new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime()
        case 'created':  return new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
        case 'alpha':    return compareLocalized(locale, a.title, b.title)
        case 'words':    return ((b as any).word_count ?? 0) - ((a as any).word_count ?? 0)
        default:         return 0
      }
    })

    return list
  }, [notes, activeFolder, search, activeTag, sortBy, unlockedNoteIds, locale])

  const handleCreateNew = () => {
    setTemplatePickerOpen(true)
  }

  // Opens only when contextual add is tapped
  useContextualAdd(handleCreateNew)

  const handleNoteCreated = (id: string) => {
    setActiveNoteId(id)
    if (window.innerWidth < 1024) setModalOpen(true)
  }

  const handleNoteClick = (id: string) => {
    // Unlocking happens only through the PIN gate (NoteCard onUnlock / editor).
    setActiveNoteId(id)
    if (window.innerWidth < 1024) setModalOpen(true)
  }

  const addCustomFolder = () => {
    const name = newFolderInput.trim()
    if (!name || allFolders.includes(name)) { setNewFolderInput(''); setShowNewFolder(false); return }
    const next = [...customFolders, name]
    setCustomFolders(next)
    localStorage.setItem(foldersKey, JSON.stringify(next))
    setNewFolderInput('')
    setShowNewFolder(false)
    setActiveFolder(name)
  }

  // Apple Notes doesn't color-code folders per-folder — every regular folder
  // uses the same tone, and only the special system folders (Pinned/Journal/
  // Templates) get a distinct icon + color to signal they're not a plain
  // user folder. A rainbow hash per custom folder name is decorative noise
  // that real Apple Notes doesn't have; keep custom folders neutral instead.
  const folderColor = (f: string) => {
    if (f === 'All') return 'text-accent'
    if (f === 'Pinned') return 'text-amber-400'
    if (f === 'Journal') return 'text-success'
    if (f === 'Templates') return 'text-info'
    return 'text-text-secondary'
  }

  const folderIcon = (f: string) => {
    const colorCls = folderColor(f)
    if (f === 'All')       return <Folder size={14} className={colorCls} />
    if (f === 'Pinned')    return <Pin size={14} className={colorCls} />
    if (f === 'Journal')   return <BookText size={14} className={colorCls} />
    if (f === 'Templates') return <LayoutTemplate size={14} className={colorCls} />
    return <FolderTree size={14} className={colorCls} />
  }

  const folderLabel = (name: string) =>
    SYSTEM_FOLDERS.includes(name) ? t(`core.notes.folder_${name.toLowerCase()}`) : name

  const folderCount = (f: string) => {
    if (f === 'All')       return (notes as Note[]).length
    if (f === 'Pinned')    return (notes as Note[]).filter(n => (n as any).pinned).length
    if (f === 'Templates') return (notes as Note[]).filter(n => (n as any).is_template).length
    return (notes as Note[]).filter(n => (n as any).folder === f).length
  }

  return (
    <div className="lg:flex lg:gap-5 lg:items-start lg:max-w-7xl">

      {/* ── Folder sidebar (desktop) ── hidden entirely while in focus mode */}
      <div className={clsx(
        'hidden lg:flex flex-col gap-1 flex-shrink-0 transition-all duration-200',
        isFocusMode ? 'lg:hidden' : (folderSidebarOpen ? 'w-44' : 'w-10')
      )}>
        {/* Sidebar toggle */}
        <button
          onClick={() => setFolderSidebarOpen(v => !v)}
          className="flex items-center justify-center w-8 h-8 rounded-lg text-text-muted hover:text-text hover:bg-surface-2 transition-colors self-end mb-1"
          title={folderSidebarOpen ? t('core.notes.collapse_folders') : t('core.notes.expand_folders')} aria-label={folderSidebarOpen ? t('core.notes.collapse_folders') : t('core.notes.expand_folders')} aria-expanded={folderSidebarOpen}
        >
          <FolderOpen size={15} />
        </button>

        {folderSidebarOpen && (
          <>
            {allFolders.map(f => (
              <button
                key={f}
                type="button"
                aria-pressed={activeFolder === f}
                onClick={() => setActiveFolder(f)}
                className={clsx(
                  'flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-left text-sm transition-all w-full',
                  activeFolder === f
                    ? 'bg-accent/15 text-accent font-medium'
                    : 'text-text-secondary hover:bg-surface-2 hover:text-text'
                )}
              >
                <span className="flex items-center gap-2 truncate min-w-0">
                  <span className="text-text-muted flex-shrink-0">{folderIcon(f)}</span>
                  <span className="truncate">{folderLabel(f)}</span>
                </span>
                <span className="text-xs text-text-muted tabular-nums flex-shrink-0">{formatNumber(folderCount(f))}</span>
              </button>
            ))}

            {/* New folder */}
            {showNewFolder ? (
              <div className="flex items-center gap-1 px-3 mt-1">
                <input
                  autoFocus
                  type="text"
                  value={newFolderInput}
                  onChange={e => setNewFolderInput(e.target.value)}
                  onKeyDown={e => { if (e.key === 'Enter') addCustomFolder(); if (e.key === 'Escape') { setShowNewFolder(false); setNewFolderInput('') } }}
                  placeholder={t('core.notes.folder_name_placeholder')}
                  className="flex-1 bg-surface border border-border rounded-md px-2 py-1 text-xs text-text focus:border-accent"
                />
                <button type="button" onClick={addCustomFolder} aria-label={t('common.add')} className="text-accent text-xs font-medium hover:text-accent/80 min-h-11 px-2 focus-visible:outline-2 focus-visible:outline-accent rounded-lg">{t('common.add')}</button>
              </div>
            ) : (
              <button
                onClick={() => setShowNewFolder(true)}
                className="flex items-center gap-2 px-3 py-2 rounded-lg text-text-muted hover:text-text hover:bg-surface-2 transition-colors text-xs w-full mt-1"
              >
                <FolderPlus size={13} /> {t('core.notes.new_folder')}
              </button>
            )}
          </>
        )}
      </div>

      {/* ── List pane ── hidden entirely while in focus mode */}
      <div className={clsx('flex-shrink-0 lg:w-72 space-y-3 relative', isFocusMode && 'lg:hidden')}>
        {/* Header */}
        <header className="flex items-center justify-between pb-3">
          <div>
            <h1 className="font-display text-2xl font-bold text-text">
              {t('core.notes.notes_title')}
            </h1>
            <p className="text-xs text-text-secondary mt-0.5">
              {(notes as Note[]).length > 0 ? t('core.notes.count', { count: (notes as Note[]).length }) : t('core.notes.tagline')}
            </p>
          </div>

          <div className="flex items-center gap-2">
            {/* Writing goal ring — Apple-vibe, mirrors Books reading goal */}
            {(notes as Note[]).length > 0 && (
              <button
                onClick={() => {
                  haptic('light')
                  setShowGoalModal(true)
                }}
                className="flex items-center gap-2.5 bg-surface border border-border px-3 py-1.5 rounded-xl hover:border-accent transition-all hover:shadow-sm"
                title={t('core.notes.goal_ring_title', { count: formatNumber(writingStats.thisMonth), goal: formatNumber(monthlyGoal) })} aria-label={t('core.notes.goal_ring_title', { count: formatNumber(writingStats.thisMonth), goal: formatNumber(monthlyGoal) })}
              >
                <div className="relative flex items-center justify-center">
                  <svg height={ringR * 2} width={ringR * 2} className="transform -rotate-90">
                    <circle
                      stroke="var(--color-border)" fill="transparent"
                      strokeWidth={ringStroke} r={ringR - ringStroke * 2}
                      cx={ringR} cy={ringR}
                    />
                    <circle
                      stroke="var(--color-accent)" fill="transparent"
                      strokeWidth={ringStroke}
                      strokeDasharray={`${ringCirc} ${ringCirc}`}
                      style={{ strokeDashoffset: ringOffset }}
                      r={ringR - ringStroke * 2} cx={ringR} cy={ringR}
                      strokeLinecap="round"
                      className="transition-all duration-500 ease-out"
                    />
                  </svg>
                  <span className="absolute text-xs font-bold text-text-secondary">{formatPercent(pct / 100)}</span>
                </div>
                <div className="text-left hidden sm:block">
                  <p className="text-xs text-text-muted uppercase tracking-wider font-semibold">{t('core.notes.writing_goal')}</p>
                  <p className="text-xs font-semibold text-text">
                    {t('core.notes.goal_ring_progress', { count: formatNumber(writingStats.thisMonth), goal: formatNumber(monthlyGoal) })}
                  </p>
                </div>
                {writingStats.streak > 1 && (
                  <span className="hidden sm:flex items-center gap-0.5 text-xs font-bold text-warning">
                    <Flame size={11} className="fill-warning" />{writingStats.streak}
                  </span>
                )}
              </button>
            )}
            <WritingGoalModal
              open={showGoalModal}
              onClose={() => setShowGoalModal(false)}
              currentGoal={monthlyGoal}
              onSaveGoal={g => {
                setMonthlyGoal(g)
                localStorage.setItem(notesGoalKey, String(g))
              }}
              thisMonthCount={writingStats.thisMonth}
              streak={writingStats.streak}
            />
          </div>
        </header>

        {/* Journal folder overview banner */}
        {activeFolder === 'Journal' && journalStats && journalStats.total > 0 && (
          <div className="p-3.5 bg-success/10 border border-success/20 rounded-xl space-y-1.5 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-text flex items-center gap-1.5">
                <BookText size={14} className="text-success" /> {t('core.notes.journal_overview')}
              </span>
              <span className="text-xs text-text-muted font-mono">{t('core.notes.this_month_count', { count: journalStats.thisMonth })}</span>
            </div>
            <div className="flex items-center gap-3 text-text-secondary text-xs">
              <span>{t('core.notes.total_entries', { count: journalStats.total })}</span>
              <span>•</span>
              <span>{t('core.notes.avg_words', { count: journalStats.avgWords })}</span>
            </div>
          </div>
        )}

        {/* Mobile folder dropdown + new-folder action */}
        <div className="lg:hidden flex items-center gap-2">
          <div className="flex-1">
            <SheetSelect
              label={t('core.notes.folder_label')}
              value={activeFolder}
              onChange={setActiveFolder}
              options={allFolders.map(f => ({ value: f, label: t('core.notes.folder_count', { folder: folderLabel(f), count: formatNumber(folderCount(f)) }) }))}
            />
          </div>
          <button
            onClick={() => setShowNewFolder(v => !v)}
            title={t('core.notes.new_folder')} aria-label={t('core.notes.new_folder')} aria-expanded={showNewFolder}
            className="flex-shrink-0 w-10 h-10 rounded-xl border border-border bg-surface text-text-muted hover:text-accent hover:border-accent/40 flex items-center justify-center transition-colors"
          >
            <FolderPlus size={16} />
          </button>
        </div>
        {showNewFolder && (
          <div className="lg:hidden flex items-center gap-1">
            <input
              autoFocus
              type="text"
              value={newFolderInput}
              onChange={e => setNewFolderInput(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter') addCustomFolder(); if (e.key === 'Escape') { setShowNewFolder(false); setNewFolderInput('') } }}
              placeholder={t('core.notes.folder_name_placeholder')}
              className="flex-1 bg-surface border border-border rounded-xl px-3 py-2 text-sm text-text focus:border-accent"
            />
            <button type="button" onClick={addCustomFolder} aria-label={t('common.add')} className="px-3 py-2 min-h-11 text-sm font-medium text-accent hover:text-accent/80 focus-visible:outline-2 focus-visible:outline-accent rounded-lg">{t('common.add')}</button>
          </div>
        )}

        {/* Search — filled pill capsule, matching iOS 26's prominent, borderless
            search fields rather than an outlined box. */}
        {(notes as Note[]).length > 0 && (
          <div className="relative">
            <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-text-muted pointer-events-none" />
            <input
              aria-label={t('core.notes.search_placeholder')}
              type="text"
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder={t('core.notes.search_placeholder')}
              className="w-full bg-surface-2 border border-transparent rounded-full pl-9 pr-9 py-2.5 text-sm text-text placeholder-text-muted focus:bg-surface focus:border-accent/40 transition-colors"
            />
            {search && (
              <button type="button" aria-label={t('core.notes.clear_search')} onClick={() => setSearch('')} className="absolute right-1.5 top-1/2 -translate-y-1/2 text-text-muted hover:text-text min-h-11 min-w-11 flex items-center justify-center focus-visible:outline-2 focus-visible:outline-accent rounded-full">
                <X size={14} />
              </button>
            )}
          </div>
        )}

        {/* Tag filter bar */}
        {allTags.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {allTags.map(tag => (
              <button
                key={tag}
                type="button"
                aria-pressed={activeTag === tag}
                onClick={() => setActiveTag(activeTag === tag ? null : tag)}
                className={`text-xs px-3 py-1 rounded-full font-medium transition-all ${
                  activeTag === tag
                    ? 'bg-accent text-bg'
                    : 'bg-accent/10 text-accent hover:bg-accent/20'
                }`}
              >
                #{tag}
              </button>
            ))}
            {activeTag && (
              <button onClick={() => setActiveTag(null)} className="text-xs px-3 py-1 rounded-full text-text-muted hover:text-text bg-surface-2 border border-border transition-colors">
                {t('core.common.clear')}
              </button>
            )}
          </div>
        )}

        {/* Sort controls */}
        {(notes as Note[]).length > 0 && (
          <SheetSelect
            label={t('core.notes.sort_by')}
            value={sortBy}
            onChange={(v) => setSortBy(v as typeof sortBy)}
            options={Object.entries(SORT_LABEL_KEYS).map(([key, labelKey]) => ({ value: key, label: t(labelKey) }))}
            className="!w-auto !bg-transparent !border-none !px-0 !py-0 gap-2 text-xs text-text-muted hover:text-text"
          />
        )}

        {/* Note list */}
        {isLoading ? (
          <div className="space-y-2">
            {Array.from({ length: 4 }).map((_, i) => (
              <NoteCardSkeleton key={i} />
            ))}
          </div>
        ) : (notes as Note[]).length === 0 ? (
          <EmptyState icon={<FileText size={40} />} title={t('core.notes.no_notes')} message={t('core.notes.no_notes_hint')} />
        ) : filtered.length === 0 ? (
          <p className="text-sm text-text-muted text-center py-8">
            {activeTag ? t('core.notes.no_tagged', { tag: activeTag }) : search ? t('core.notes.no_match', { query: search }) : t('core.notes.no_in_folder', { folder: folderLabel(activeFolder) })}
          </p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-3">
            {filtered.map(note => (
              <div key={note.id} data-item-id={note.id} className="rounded-2xl">
                <NoteCard
                  note={note}
                  isActive={activeNoteId === note.id}
                  folders={customFolders}
                  onClick={() => handleNoteClick(note.id)}
                  onDelete={(id) => {
                    deleteNote.mutate(id)
                    if (activeNoteId === id) setActiveNoteId(null)
                  }}
                  searchTerm={search}
                  isUnlocked={unlockedNoteIds.has(note.id)}
                  onUnlock={(id) => setUnlockedNoteIds(prev => new Set(prev).add(id))}
                />
              </div>
            ))}
          </div>
        )}
      </div>

      {/* ── Desktop inline editor ── takes the full row when focus mode is on */}
      <div className="hidden lg:block flex-1 sticky top-20">
        {activeNote
          ? <DesktopNoteEditor
              key={activeNote.id}
              note={activeNote}
              allNotes={notes as Note[]}
              onOpenNote={id => { setActiveNoteId(id) }}
              isFocusMode={isFocusMode}
              onToggleFocusMode={() => setIsFocusMode(v => !v)}
              isLocked={!!(activeNote as any)?.pin_hash && !unlockedNoteIds.has(activeNote.id)}
              onUnlock={() => setUnlockedNoteIds(prev => new Set(prev).add(activeNote.id))}
            />
          : <DesktopEditorPlaceholder />
        }
      </div>

      {/* ── Modal: mobile ── */}
      <div className="lg:hidden">
        <NoteEditorModal
          note={activeNote}
          open={modalOpen}
          onOpenChange={(open) => {
            setModalOpen(open)
            if (!open) setActiveNoteId(null)
          }}
          onOpenNote={(id) => {
            setActiveNoteId(id)
            setModalOpen(true)
          }}
          isUnlocked={activeNote ? unlockedNoteIds.has(activeNote.id) : false}
          onUnlock={(id) => setUnlockedNoteIds(prev => new Set(prev).add(id))}
        />
      </div>

      {/* ── Template picker ── */}
      <TemplatePicker
        open={templatePickerOpen}
        onOpenChange={setTemplatePickerOpen}
        onNoteCreated={handleNoteCreated}
      />
    </div>
  )
}
