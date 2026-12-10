import React, { useState, useMemo, useId } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import * as Dialog from '@radix-ui/react-dialog'
import {
  ChevronLeft, Quote as QuoteIcon, X, Award, BookOpen, Smartphone, Headphones, Library,
  TrendingUp, Clock, Zap, BarChart2, Target,
} from 'lucide-react'
import { useBookQuery } from '../../hooks/useBooksQuery'
import { useBookMutations } from '../../hooks/useBookMutations'
import { useQuotesQuery } from '../../hooks/useQuotesQuery'
import { useQuoteMutations } from '../../hooks/useQuoteMutations'
import { Star } from 'lucide-react'
import { haptic } from '../../lib/haptic'
import { differenceInDays, format, parseISO } from 'date-fns'
import clsx from 'clsx'
import { useTranslation, parseLocalizedNumber } from '../../i18n'

// ─── Types ─────────────────────────────────────────────────────────────────
interface ReadingSession {
  id: string
  date: string        // yyyy-MM-dd
  start_page: number
  end_page: number
  duration_minutes: number | null
  created_at: string
}

// ─── Constants ──────────────────────────────────────────────────────────────
const SOURCE_LABELS: Record<'physical' | 'ebook' | 'audiobook' | 'library', { labelKey: string; icon: React.ComponentType<any> }> = {
  physical:  { labelKey: 'domains.books.sourcePhysical',  icon: BookOpen },
  ebook:     { labelKey: 'domains.books.sourceEbook',     icon: Smartphone },
  audiobook: { labelKey: 'domains.books.sourceAudiobook', icon: Headphones },
  library:   { labelKey: 'domains.books.sourceLibrary',   icon: Library },
}

// ─── Sub-components ─────────────────────────────────────────────────────────
function StarRating({ value, size = 16 }: { value: number | null; size?: number }) {
  const { t } = useTranslation()
  if (!value) return null
  return (
    <div role="img" aria-label={t('domains.books.ratingValue', { count: value })} className="flex items-center gap-1">
      {[1, 2, 3, 4, 5].map(n => (
        <Star key={n} size={size}
          className={n <= value ? 'text-warning fill-warning' : 'text-border'}
          strokeWidth={1.5}
        />
      ))}
    </div>
  )
}

/** Mini SVG bar-chart sparkline for pages-per-session */
function SessionSparkline({ sessions }: { sessions: ReadingSession[] }) {
  const { t, formatDate } = useTranslation()
  if (sessions.length === 0) return null
  const values = sessions.map(s => s.end_page - s.start_page)
  const max = Math.max(...values, 1)
  const W = 180
  const H = 40
  const BAR_W = Math.min(20, Math.floor((W - 4) / values.length) - 2)
  const gap = values.length > 1 ? (W - BAR_W * values.length) / (values.length - 1) : 0

  return (
    <svg role="img" aria-label={t('domains.books.sparklineSummary', { count: sessions.length, longest: max })} width={W} height={H} className="overflow-visible">
      {values.map((v, i) => {
        const barH = Math.max(2, Math.round((v / max) * (H - 6)))
        const x = i * (BAR_W + gap)
        const y = H - barH
        return (
          <g key={i}>
            <rect x={x} y={y} width={BAR_W} height={barH}
              rx={3} fill="currentColor"
              className="text-accent/70"
            />
            <title>{t('domains.books.sessionBarTitle', { count: v, date: formatDate(parseISO(sessions[i].date)) })}</title>
          </g>
        )
      })}
    </svg>
  )
}

// ─── Derived Stats ───────────────────────────────────────────────────────────
function deriveReadingStats(
  sessions: ReadingSession[],
  startedAt: string | null,
  finishedAt: string | null,
  totalPages: number | null,
  currentPage: number
) {
  if (sessions.length === 0) return null

  const sortedSessions = [...sessions].sort((a, b) => a.date.localeCompare(b.date))
  const firstDate = startedAt ? parseISO(startedAt) : parseISO(sortedSessions[0].date)
  const lastDate  = finishedAt ? parseISO(finishedAt) : new Date()
  const daysReading = Math.max(1, differenceInDays(lastDate, firstDate) + 1)

  const totalPagesRead = sortedSessions.reduce((sum, s) => sum + (s.end_page - s.start_page), 0)
  const avgPagesPerDay = Math.round(totalPagesRead / daysReading)

  const sessionsWithDuration = sortedSessions.filter(s => s.duration_minutes && s.duration_minutes > 0)
  const totalMinutes = sessionsWithDuration.reduce((sum, s) => sum + (s.duration_minutes ?? 0), 0)
  const avgSpeed = sessionsWithDuration.length > 0 && totalMinutes > 0
    ? Math.round((totalPagesRead / totalMinutes) * 60)
    : null  // pages/hour

  const longestSession = Math.max(...sortedSessions.map(s => s.end_page - s.start_page))

  // Estimated finish
  let estimatedFinish: string | null = null
  if (totalPages && avgPagesPerDay > 0 && !finishedAt) {
    const pagesLeft = totalPages - currentPage
    const daysLeft  = Math.ceil(pagesLeft / avgPagesPerDay)
    const finishDate = new Date()
    finishDate.setDate(finishDate.getDate() + daysLeft)
    estimatedFinish = finishDate.toISOString()
  }

  // Achievement badges
  const badges: { icon: string; labelKey: string }[] = []
  if (avgSpeed !== null && avgSpeed >= 50) badges.push({ icon: '🔥', labelKey: 'domains.books.badgeSpeed' })
  if (longestSession >= 100)              badges.push({ icon: '📚', labelKey: 'domains.books.badgeMarathon' })
  if (finishedAt && startedAt && differenceInDays(parseISO(finishedAt), parseISO(startedAt)) <= 7)
    badges.push({ icon: '⚡', labelKey: 'domains.books.badgeLightning' })
  if (sessions.length >= 10)              badges.push({ icon: '🗓️', labelKey: 'domains.books.badgeConsistent' })

  return { avgPagesPerDay, avgSpeed, daysReading, longestSession, estimatedFinish, totalPagesRead, badges, sortedSessions }
}

// ─── Main Page ───────────────────────────────────────────────────────────────
export function BookDetailPage() {
  const { t, formatNumber, formatPercent, formatDate } = useTranslation()
  const uid = useId()
  const currentPageId = `${uid}-current-page`
  const durationId = `${uid}-duration`
  const shelfLabel = (name: string) => t(`domains.books.shelves.${name}`, name)
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const { data: book, isLoading } = useBookQuery(id || '')
  const { updateBook } = useBookMutations()

  const { data: quotes = [], isLoading: isLoadingQuotes } = useQuotesQuery(id || null)
  const { addQuote, deleteQuote } = useQuoteMutations(id || '')

  const [quoteText, setQuoteText] = useState('')
  const [quotePage, setQuotePage] = useState('')

  // Progress log modal
  const [currentPageInput, setCurrentPageInput] = useState('')
  const [durationInput, setDurationInput]       = useState('')
  const [showLogModal, setShowLogModal]         = useState(false)

  const sessions: ReadingSession[] = useMemo(() => {
    try {
      const raw = book?.reading_sessions
      if (!raw || !Array.isArray(raw)) return []
      return raw as unknown as ReadingSession[]
    } catch { return [] }
  }, [book?.reading_sessions])

  if (isLoading) {
    return (
      <div className="min-h-[50vh] flex items-center justify-center">
        <div className="w-8 h-8 border-2 border-accent/30 border-t-accent rounded-full animate-spin" />
      </div>
    )
  }

  if (!book) {
    return (
      <div className="space-y-4 max-w-xl mx-auto py-12 text-center">
        <p className="text-text-secondary text-sm">{t('domains.books.bookNotFound')}</p>
        <button onClick={() => navigate('/books')}
          className="px-4 py-2 bg-surface-2 border border-border text-xs rounded-xl font-medium text-text hover:text-accent transition-colors">
          {t('domains.books.backToLibrary')}
        </button>
      </div>
    )
  }

  const pagesLeft   = book.total_pages ? Math.max(0, book.total_pages - (book.current_page || 0)) : null
  const progressPct = book.total_pages
    ? Math.min(100, Math.round(((book.current_page || 0) / book.total_pages) * 100))
    : null

  const stats = deriveReadingStats(sessions, book.started_at, book.finished_at, book.total_pages, book.current_page || 0)

  const handleLogSession = async (e: React.FormEvent) => {
    e.preventDefault()
    const newPage = Math.round(parseLocalizedNumber(currentPageInput))
    if (isNaN(newPage) || newPage < 0) return

    const prevPage = book.current_page || 0
    const startPage = Math.min(prevPage, newPage)
    const endPage   = Math.max(prevPage, newPage)
    const duration  = durationInput ? Math.round(parseLocalizedNumber(durationInput)) : null

    // Build a new session entry
    const newSession: ReadingSession = {
      id: crypto.randomUUID(),
      date: format(new Date(), 'yyyy-MM-dd'),
      start_page: startPage,
      end_page: endPage,
      duration_minutes: (duration && duration > 0) ? duration : null,
      created_at: new Date().toISOString(),
    }

    const updatedSessions = [...sessions, newSession]

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const updates: any = {
      current_page: newPage,
      reading_sessions: updatedSessions,
    }

    // Auto set started_at if first update
    if (!book.started_at && book.status !== 'finished') {
      updates.started_at = format(new Date(), 'yyyy-MM-dd')
    }
    if (book.status === 'to-read' && newPage > 0) {
      updates.status = 'reading'
    }

    if (book.total_pages && newPage >= book.total_pages && book.status !== 'finished') {
      updates.status      = 'finished'
      updates.finished_at = format(new Date(), 'yyyy-MM-dd')
    }

    await updateBook.mutateAsync({ id: book.id, updates })
    setCurrentPageInput('')
    setDurationInput('')
    setShowLogModal(false)
    haptic('success')
  }

  const handleAddQuote = (e: React.FormEvent) => {
    e.preventDefault()
    const text = quoteText.trim()
    if (!text) return
    haptic('light')
    addQuote.mutate({ text, page: quotePage ? Math.round(parseLocalizedNumber(quotePage)) : null }, {
      onSuccess: () => { setQuoteText(''); setQuotePage('') }
    })
  }

  const statusColor = {
    'reading':   'text-info bg-info/10 border-info/20',
    'finished':  'text-success bg-success/10 border-success/20',
    'abandoned': 'text-warning bg-warning/10 border-warning/20',
    'to-read':   'text-text-muted bg-surface-2 border-border/80',
  }[book.status] ?? 'text-text-muted bg-surface-2'

  const statusLabel = t({
    'to-read': 'domains.books.statusToRead', 'reading': 'domains.books.statusReading',
    'finished': 'domains.books.statusFinished', 'abandoned': 'domains.books.statusAbandoned',
  }[book.status] ?? '', book.status)

  const sourceLabelObj = book.source ? (SOURCE_LABELS[book.source] ?? null) : null
  const SourceIcon = sourceLabelObj?.icon

  const shelves: string[] = Array.isArray(book.shelves)
    ? (book.shelves as unknown[]).filter((s): s is string => typeof s === 'string')
    : []

  return (
    <div className="space-y-6 lg:max-w-4xl">
      <button onClick={() => navigate('/books')}
        className="flex items-center gap-1 text-xs font-semibold text-text-secondary hover:text-text transition-colors">
        <ChevronLeft size={16} /> {t('domains.books.backToLibrary')}
      </button>

      {/* ── Hero ── */}
      <div className="bg-surface border border-border rounded-2xl p-6 shadow-[var(--shadow-card)] flex flex-col items-center text-center gap-3">
        <div className="w-28 h-40 rounded-xl overflow-hidden bg-surface-2 border border-border flex items-center justify-center flex-shrink-0 shadow-md">
          {book.cover_url
            ? <img src={book.cover_url} alt="" className="w-full h-full object-cover" />
            : <span className="text-3xl opacity-25">📘</span>
          }
        </div>

        <div className="space-y-1">
          <h1 className="text-xl md:text-2xl font-display text-text font-bold leading-snug">
            {book.title}
          </h1>
          {book.author && (
            <p className="text-sm text-text-secondary">
              {t('domains.books.byAuthor', { author: '' }).trim()}{' '}
              <button
                onClick={() => navigate(`/books/author/${encodeURIComponent(book.author!)}`)}
                className="font-medium text-text hover:text-accent transition-colors"
              >
                {book.author}
              </button>
            </p>
          )}
        </div>

        <div className="flex flex-wrap justify-center gap-2 items-center">
          <span className={clsx('text-xs font-bold uppercase tracking-wider px-3 py-0.5 rounded-full border', statusColor)}>
            {statusLabel}
          </span>
          {sourceLabelObj && SourceIcon && (
            <span className="flex items-center gap-1 text-xs font-medium bg-surface-2 border border-border text-text-secondary px-3 py-0.5 rounded-full">
              <SourceIcon size={10} />
              <span>{t(sourceLabelObj.labelKey)}</span>
            </span>
          )}
          {book.genre && (
            <span className="text-xs font-medium bg-accent/10 border border-accent/25 text-accent px-3 py-0.5 rounded-full">
              🏷️ {book.genre}
            </span>
          )}
        </div>

        {book.rating && (
          <StarRating value={book.rating} size={15} />
        )}

        {shelves.length > 0 && (
          <div className="flex flex-wrap justify-center gap-1">
            {shelves.map(shelf => (
              <span key={shelf} className="text-xs bg-surface-2 border border-border text-text-muted px-2 py-0.5 rounded-md font-medium">
                📁 {shelfLabel(shelf)}
              </span>
            ))}
          </div>
        )}

        {(book.status === 'reading' || book.status === 'to-read') && (
          <button
            onClick={() => {
              setCurrentPageInput(String(book.current_page || ''))
              haptic('light')
              setShowLogModal(true)
            }}
            className="mt-1 px-5 py-2 bg-accent text-bg font-semibold text-xs rounded-xl hover:bg-accent-dim transition-colors flex items-center gap-2 shadow-sm"
          >
            <BookOpen size={14} /> {t('domains.books.updateProgress')}
          </button>
        )}
      </div>

      {/* ── Two-column layout ── */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-5">

        {/* Left / Main Column */}
        <div className="md:col-span-2 space-y-5">

          {/* Progress bar */}
          {book.total_pages ? (
            <div className="bg-surface border border-border p-4 rounded-2xl shadow-[var(--shadow-card)] space-y-3">
              <div className="flex justify-between items-center">
                <h3 className="text-xs font-bold uppercase tracking-wider text-text-muted">{t('domains.books.progress')}</h3>
                <span className="text-xs font-bold text-text">{formatPercent((progressPct ?? 0) / 100)}</span>
              </div>
              <div role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progressPct ?? 0} aria-label={t('domains.books.progress')} className="h-2.5 bg-surface-2 rounded-full overflow-hidden border border-border">
                <div
                  className="h-full bg-info/60 rounded-full transition-all duration-500 ease-out"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
              <div className="flex justify-between text-xs text-text-secondary">
                <span>{t('domains.books.pageN', { page: formatNumber(book.current_page || 0) })}</span>
                <span>{t('domains.books.pagesLeft', { count: pagesLeft ?? 0 })}</span>
                <span>{t('domains.books.ofTotal', { total: formatNumber(book.total_pages) })}</span>
              </div>
            </div>
          ) : (
            book.status === 'reading' && (
              <div className="bg-surface border border-border p-4 rounded-2xl shadow-[var(--shadow-card)]">
                <p className="text-xs text-text-muted italic text-center">
                  {t('domains.books.addTotalPages')}
                </p>
              </div>
            )
          )}

          {/* ── Reading Stats panel ── */}
          {stats && (
            <div className="bg-surface border border-border p-4 rounded-2xl shadow-[var(--shadow-card)] space-y-4">
              <h3 className="text-xs font-bold uppercase tracking-wider text-text-muted flex items-center gap-2">
                <BarChart2 size={14} className="text-accent" /> {t('domains.books.readingStats')}
              </h3>

              {/* Achievement badges */}
              {stats.badges.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {stats.badges.map(b => (
                    <span key={b.labelKey} className="text-xs font-bold px-3 py-1 rounded-full bg-accent/10 border border-accent/20 text-accent flex items-center gap-1">
                      {b.icon} {t(b.labelKey)}
                    </span>
                  ))}
                </div>
              )}

              {/* Stats grid */}
              <div className="grid grid-cols-2 gap-3">
                <div className="bg-surface-2 border border-border rounded-xl p-3 space-y-0.5">
                  <div className="flex items-center gap-1 text-xs text-text-muted uppercase tracking-wider font-semibold">
                    <TrendingUp size={10} /> {t('domains.books.avgPace')}
                  </div>
                  <p className="text-lg font-display font-bold text-text">
                    {stats.avgPagesPerDay}
                    <span className="text-xs text-text-muted font-normal ml-1">{t('domains.books.pagesPerDayUnit')}</span>
                  </p>
                </div>

                {stats.avgSpeed !== null && (
                  <div className="bg-surface-2 border border-border rounded-xl p-3 space-y-0.5">
                    <div className="flex items-center gap-1 text-xs text-text-muted uppercase tracking-wider font-semibold">
                      <Zap size={10} /> {t('domains.books.readingSpeed')}
                    </div>
                    <p className="text-lg font-display font-bold text-text">
                      {stats.avgSpeed}
                      <span className="text-xs text-text-muted font-normal ml-1">{t('domains.books.pagesPerHourUnit')}</span>
                    </p>
                  </div>
                )}

                <div className="bg-surface-2 border border-border rounded-xl p-3 space-y-0.5">
                  <div className="flex items-center gap-1 text-xs text-text-muted uppercase tracking-wider font-semibold">
                    <Clock size={10} /> {t('domains.books.daysReading')}
                  </div>
                  <p className="text-lg font-display font-bold text-text">
                    {stats.daysReading}
                    <span className="text-xs text-text-muted font-normal ml-1">{t('domains.books.daysUnit')}</span>
                  </p>
                </div>

                <div className="bg-surface-2 border border-border rounded-xl p-3 space-y-0.5">
                  <div className="flex items-center gap-1 text-xs text-text-muted uppercase tracking-wider font-semibold">
                    <Award size={10} /> {t('domains.books.longestSession')}
                  </div>
                  <p className="text-lg font-display font-bold text-text">
                    {stats.longestSession}
                    <span className="text-xs text-text-muted font-normal ml-1">{t('domains.books.pagesUnit')}</span>
                  </p>
                </div>

                {stats.estimatedFinish && (
                  <div className="col-span-2 bg-accent/5 border border-accent/20 rounded-xl p-3 space-y-0.5">
                    <div className="flex items-center gap-1 text-xs text-accent uppercase tracking-wider font-semibold">
                      <Target size={10} /> {t('domains.books.estFinish')}
                    </div>
                    <p className="text-sm font-display font-bold text-accent">
                      {formatDate(parseISO(stats.estimatedFinish))}
                    </p>
                  </div>
                )}
              </div>

              {/* Sessions sparkline */}
              {stats.sortedSessions.length > 1 && (
                <div className="space-y-2">
                  <p className="text-xs text-text-muted uppercase tracking-wider font-semibold">
                    {t('domains.books.pagesPerSession', { count: stats.sortedSessions.length })}
                  </p>
                  <SessionSparkline sessions={stats.sortedSessions} />
                  <div className="flex justify-between text-xs text-text-muted">
                    <span>{stats.sortedSessions[0] ? formatDate(parseISO(stats.sortedSessions[0].date)) : ''}</span>
                    <span>{stats.sortedSessions.length ? formatDate(parseISO(stats.sortedSessions[stats.sortedSessions.length - 1].date)) : ''}</span>
                  </div>
                </div>
              )}

              {/* Recent sessions list */}
              <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                <p className="text-xs text-text-muted uppercase tracking-wider font-semibold sticky top-0 bg-surface pb-1">{t('domains.books.recentSessions')}</p>
                {[...stats.sortedSessions].reverse().slice(0, 8).map(s => (
                  <div key={s.id} className="flex items-center justify-between text-xs text-text-secondary bg-surface-2 px-3 py-2 rounded-lg border border-border/60">
                    <span className="text-text-muted">{formatDate(parseISO(s.date))}</span>
                    <span className="font-semibold text-text">{t('domains.books.pagesCount', { count: s.end_page - s.start_page })}</span>
                    {s.duration_minutes && (
                      <span className="text-text-muted flex items-center gap-0.5">
                        <Clock size={9} /> {t('domains.books.minutesShort', { count: s.duration_minutes })}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Reflection */}
          {book.status === 'finished' && book.reflection && (
            <div className="bg-surface border border-border p-4 rounded-2xl shadow-[var(--shadow-card)] space-y-3">
              <h3 className="text-xs font-bold uppercase tracking-wider text-text-muted flex items-center gap-2">
                <Award size={14} className="text-success" /> {t('domains.books.finishReflection')}
              </h3>
              <div className="space-y-4 mt-2">
                {book.reflection.split('\n\n').map((section, i) => (
                  <div key={i} className="border-l-2 border-success/30 pl-3">
                    {section.split('\n').map((line, j) => (
                      <p key={j} className={clsx('text-xs leading-relaxed',
                        line.startsWith('**') ? 'font-semibold text-text mt-1' : 'text-text-secondary mt-0.5'
                      )}>
                        {line.replace(/\*\*/g, '')}
                      </p>
                    ))}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Abandon reason */}
          {book.status === 'abandoned' && book.abandon_reason && (
            <div className="bg-surface border border-border p-4 rounded-2xl shadow-[var(--shadow-card)]">
              <h3 className="text-xs font-bold uppercase tracking-wider text-text-muted mb-2">{t('domains.books.abandonReason')}</h3>
              <p className="text-sm text-text italic">"{book.abandon_reason}"</p>
            </div>
          )}
        </div>

        {/* Right Column */}
        <div className="space-y-5">

          {/* Details */}
          <div className="bg-surface border border-border p-4 rounded-2xl shadow-[var(--shadow-card)] space-y-4 text-xs">
            <h3 className="text-xs font-bold uppercase tracking-wider text-text-muted">{t('domains.books.details')}</h3>
            <div className="space-y-2">
              {[
                { label: t('domains.books.language'),  value: book.language || '—' },
                { label: t('domains.books.isbn'),      value: book.isbn || '—' },
                { label: t('domains.books.addedOn'),   value: book.added_at ? formatDate(parseISO(book.added_at)) : null },
                { label: t('domains.books.started'),   value: book.started_at ? formatDate(parseISO(book.started_at)) : null },
                { label: t('domains.books.finishedOn'), value: book.finished_at ? formatDate(parseISO(book.finished_at)) : null },
                { label: t('domains.books.sessions'),  value: sessions.length > 0 ? t('domains.books.sessionsLogged', { count: sessions.length }) : null },
              ].filter(r => r.value).map(r => (
                <div key={r.label} className="flex justify-between border-b border-border/40 pb-2 last:border-0 last:pb-0">
                  <span className="text-text-secondary">{r.label}</span>
                  <span className="text-text font-semibold">{r.value}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Quotes */}
          <div className="bg-surface border border-border p-4 rounded-2xl shadow-[var(--shadow-card)] space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-text-muted flex items-center gap-2">
              <QuoteIcon size={14} /> {t('domains.books.quotes')}
            </h3>
            <form onSubmit={handleAddQuote} className="space-y-2">
              <textarea
                required rows={2}
                value={quoteText}
                onChange={e => setQuoteText(e.target.value)}
                placeholder={t('domains.books.quotePlaceholderShort')} aria-label={t('domains.books.quotes')}
                className="selectable w-full bg-surface-2 border border-border rounded-xl px-3 py-2 text-xs text-text placeholder-text-muted focus:border-accent resize-none"
              />
              <div className="flex gap-2">
                <input
                  type="text" inputMode="numeric" aria-label={t('domains.books.pageNumber')}
                  value={quotePage}
                  onChange={e => setQuotePage(e.target.value)}
                  placeholder={t('domains.books.pageNumber')}
                  className="selectable w-20 bg-surface-2 border border-border rounded-xl px-3 py-2 text-xs text-text placeholder-text-muted focus:border-accent"
                />
                <button aria-label={t('domains.books.saveQuote')} type="submit"
                  disabled={!quoteText.trim() || addQuote.isPending}
                  className="flex-1 py-2 bg-accent text-bg font-semibold text-xs rounded-xl hover:bg-accent-dim transition-colors disabled:opacity-40">
                  {t('domains.books.saveQuote')}
                </button>
              </div>
            </form>
            <div className="space-y-3 pt-2 max-h-72 overflow-y-auto pr-1">
              {isLoadingQuotes && (
                <div className="flex justify-center py-4">
                  <div className="w-4 h-4 border-2 border-accent/30 border-t-accent rounded-full animate-spin" />
                </div>
              )}
              {!isLoadingQuotes && quotes.length === 0 && (
                <p className="text-xs text-text-muted italic text-center py-4">{t('domains.books.noQuotes')}</p>
              )}
              {quotes.map(q => (
                <div key={q.id} className="group/quote relative bg-surface-2 border border-border p-3 rounded-xl">
                  <p className="text-xs text-text leading-relaxed italic">"{q.text}"</p>
                  {q.page && <p className="text-xs text-text-muted mt-2">{t('domains.books.quotePage', { page: formatNumber(q.page) })}</p>}
                  <button
                    onClick={() => { haptic('light'); deleteQuote.mutate(q.id) }}
                    className="absolute top-2 right-2 p-1 min-w-11 min-h-11 flex items-center justify-center text-text-muted opacity-100 sm:opacity-0 sm:group-hover/quote:opacity-100 focus:opacity-100 hover:text-danger transition-all"
                    title={t('domains.books.deleteQuote')} aria-label={t('domains.books.deleteQuote')}
                  >
                    <X size={12} />
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* ── Update Progress Dialog ── */}
      <Dialog.Root open={showLogModal} onOpenChange={setShowLogModal}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-bg/85 backdrop-blur-sm" />
          <Dialog.Content
            className="fixed bottom-0 left-0 right-0 z-50 bg-surface border-t border-border rounded-t-2xl p-5 shadow-2xl sm:inset-auto sm:left-1/2 sm:-translate-x-1/2 sm:top-1/2 sm:-translate-y-1/2 sm:w-full sm:max-w-sm sm:rounded-2xl sm:border"
            style={{ paddingBottom: 'max(1.25rem, env(safe-area-inset-bottom))' }}
          >
            <div className="w-10 h-1 rounded-full bg-border mx-auto mb-4 sm:hidden" />
            <div className="flex items-center justify-between mb-5">
              <Dialog.Title className="text-base font-medium text-text">{t('domains.books.updateProgress')}</Dialog.Title>
              <Dialog.Close aria-label={t('common.close')} className="text-text-muted hover:text-text min-w-11 min-h-11 flex items-center justify-center"><X size={18} /></Dialog.Close>
            </div>

            <form onSubmit={handleLogSession} className="space-y-4">
              {/* Current page */}
              <div>
                <label htmlFor={currentPageId} className="block text-xs text-text-muted mb-2 uppercase tracking-wider">
                  {t('domains.books.currentPage')}
                </label>
                <input
                  id={currentPageId}
                  required autoFocus
                  type="text"
                  inputMode="numeric"
                  value={currentPageInput}
                  onChange={e => setCurrentPageInput(e.target.value)}
                  placeholder={t('domains.books.currentPagePlaceholder', { page: Math.min((book.current_page || 0) + 20, book.total_pages || 999) })}
                  className="selectable w-full bg-surface-2 border border-border rounded-xl px-4 py-3 text-text text-lg font-semibold focus:border-accent"
                />
                {book.total_pages ? (
                  <p className="text-xs text-text-muted mt-2 text-right">
                    {t('domains.books.ofTotalPagesLong', { total: formatNumber(book.total_pages) })}
                  </p>
                ) : null}
              </div>

              {/* Optional duration */}
              <div>
                <label htmlFor={durationId} className="block text-xs text-text-muted mb-2 uppercase tracking-wider flex items-center gap-1">
                  <Clock size={10} /> {t('domains.books.timeSpent')}
                  <span className="text-text-muted/60 normal-case tracking-normal ml-1">{t('domains.books.optional')}</span>
                </label>
                <input
                  id={durationId}
                  type="text"
                  inputMode="numeric"
                  value={durationInput}
                  onChange={e => setDurationInput(e.target.value)}
                  placeholder={t('domains.books.durationPlaceholder')}
                  className="selectable w-full bg-surface-2 border border-border rounded-xl px-4 py-3 text-text text-lg font-semibold focus:border-accent"
                />
                <p className="text-xs text-text-muted mt-2">
                  {t('domains.books.durationHint')}
                </p>
              </div>

              <button aria-label={updateBook.isPending ? t('domains.books.saving') : t('domains.books.saveProgress')}
                type="submit"
                disabled={updateBook.isPending}
                className="w-full py-3 bg-accent text-bg font-semibold rounded-xl hover:bg-accent-dim transition-colors disabled:opacity-50"
              >
                {updateBook.isPending ? t('domains.books.saving') : t('domains.books.saveProgress')}
              </button>
            </form>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  )
}
