import { useState, useEffect } from 'react'
import { useAuth } from './useAuth'
import { useTranslation, matchesSearch } from '../i18n'
import { selectRows } from '../lib/online'
import type { Book, InboxItem, Note, Task } from '../types/models'

export type SearchResult = {
  id: string
  type: 'task' | 'note' | 'inbox' | 'book'
  title: string
  subtitle?: string
  date?: string
  path: string
}

export function useGlobalSearch(query: string) {
  const { t, formatDate } = useTranslation()
  const { user } = useAuth()
  const [results, setResults] = useState<SearchResult[]>([])
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    if (!user || query.trim().length < 2) {
      setResults([])
      return
    }

    let isMounted = true
    const search = async () => {
      setLoading(true)
      try {
        // Accent-insensitive matching runs client-side over the user's rows.
        const [allTasks, allNotes, allInbox, allBooks] = await Promise.all([
          selectRows<Task>('tasks', user.id),
          selectRows<Note>('notes', user.id),
          selectRows<InboxItem>('inbox_items', user.id),
          selectRows<Book>('books', user.id),
        ])
        const tasks = allTasks.filter(task => matchesSearch(query, task.title))
        // PIN-locked notes match on title only; content is never searched or snippeted while locked.
        const notes = allNotes.filter(
          n => matchesSearch(query, n.title) || (!n.pin_hash && matchesSearch(query, n.content)),
        )
        const inbox = allInbox.filter(i => matchesSearch(query, i.text))
        const books = allBooks.filter(b => matchesSearch(query, b.title, b.author))

        if (!isMounted) return

        const formatted: SearchResult[] = [
          ...tasks.map(task => ({ id: task.id, type: 'task' as const, title: task.title, subtitle: task.completed ? t('core.search.status_completed') : t('core.search.status_pending'), date: task.date, path: `/tasks?date=${task.date}&highlight=${task.id}` })),
          ...notes.map(n => ({ id: n.id, type: 'note' as const, title: n.title, subtitle: n.pin_hash ? t('core.search.locked_note') : t('core.search.note_subtitle', { date: formatDate(new Date(n.date + 'T12:00:00'), { day: 'numeric', month: 'short', year: 'numeric' }) }), date: n.date, path: `/notes?highlight=${n.id}` })),
          ...inbox.map(i => ({ id: i.id, type: 'inbox' as const, title: i.text, subtitle: t('core.search.inbox_subtitle', { status: i.processed ? t('core.search.status_processed') : t('core.search.status_pending') }), path: `/inbox?highlight=${i.id}` })),
          ...books.map(b => ({ id: b.id, type: 'book' as const, title: b.title, subtitle: b.author || t('core.search.book_fallback'), path: `/books/${b.id}` }))
        ]

        setResults(formatted)
      } catch (err) {
        console.error('Search failed', err)
        if (isMounted) setResults([])
      } finally {
        if (isMounted) setLoading(false)
      }
    }

    const timer = setTimeout(search, 300) // 300ms debounce
    return () => { isMounted = false; clearTimeout(timer) }
  }, [query, user, t, formatDate])

  return { results, loading }
}
