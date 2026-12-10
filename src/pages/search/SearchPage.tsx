import { useState, useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../../hooks/useAuth'
import { useQuery } from '@tanstack/react-query'
import { table, throwIfError } from '../../lib/online'
import { Search, CheckSquare, DollarSign, Target, BookOpen, FileText, Inbox, X } from 'lucide-react'
import { useTranslation, matchesSearch } from '../../i18n'

type Module = 'all' | 'tasks' | 'transactions' | 'goals' | 'notes' | 'books' | 'inbox'

interface Result {
  id: string
  module: Module
  title: string
  subtitle?: string
  date?: string
  url: string
}

function useAllData() {
  const { user } = useAuth()
  return useQuery({
    queryKey: ['search_corpus', user?.id],
    enabled: !!user,
    staleTime: 30_000,
    queryFn: async () => {
      const fetchTable = async (name: string, columns: string) => {
        const { data, error } = await table(name)
          .select(columns)
          .eq('user_id', user!.id)
          .is('deleted_at', null)
        throwIfError(error)
        return data ?? []
      }
      const [tasks, txns, goals, notes, books, inbox] = await Promise.all([
        fetchTable('tasks', 'id,title,date,completed'),
        fetchTable('transactions', 'id,description,category,date,type,amount'),
        fetchTable('goals', 'id,name,state'),
        fetchTable('notes', 'id,title,content,date,pin_hash'),
        fetchTable('books', 'id,title,author,status'),
        fetchTable('inbox_items', 'id,text,type,processed'),
      ])
      return { tasks, txns, goals, notes, books, inbox }
    }
  })
}

const MODULE_ICONS: Record<string, React.ReactNode> = {
  tasks:        <CheckSquare size={14} />,
  transactions: <DollarSign size={14} />,
  goals:        <Target size={14} />,
  notes:        <FileText size={14} />,
  books:        <BookOpen size={14} />,
  inbox:        <Inbox size={14} />,
}

const MODULE_COLORS: Record<string, string> = {
  tasks:        'text-accent bg-accent/10',
  transactions: 'text-success bg-success/10',
  goals:        'text-info bg-info/10',
  notes:        'text-warning bg-warning/10',
  books:        'text-text-secondary bg-surface-2',
  inbox:        'text-text-muted bg-surface-2',
}

const MODULES: { value: Module; labelKey: string }[] = [
  { value: 'all',          labelKey: 'core.search.module_all'     },
  { value: 'tasks',        labelKey: 'core.search.module_tasks'   },
  { value: 'notes',        labelKey: 'core.search.module_notes'   },
  { value: 'goals',        labelKey: 'core.search.module_goals'   },
  { value: 'books',        labelKey: 'core.search.module_books'   },
  { value: 'transactions', labelKey: 'core.search.module_finance' },
  { value: 'inbox',        labelKey: 'core.search.module_inbox'   },
]

export function SearchPage() {
  const { t: tr, formatDate, formatNumber } = useTranslation()
  const [query, setQuery] = useState('')
  const [module, setModule] = useState<Module>('all')
  const navigate = useNavigate()
  const { data } = useAllData()

  const results = useMemo((): Result[] => {
    if (!query.trim() || !data) return []

    const hits: Result[] = []
    const match = (str?: string | null) => matchesSearch(query, str)

    if (module === 'all' || module === 'tasks') {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      for (const t of (data.tasks as any[])) {
        if (match(t.title)) {
          hits.push({ id: t.id, module: 'tasks', title: t.title,
            subtitle: t.completed ? tr('core.search.status_completed') : tr('core.search.status_pending'), date: t.date,
            url: `/tasks?date=${t.date}&highlight=${t.id}` })
        }
      }
    }
    if (module === 'all' || module === 'notes') {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      for (const n of (data.notes as any[])) {
        // PIN-locked notes match on title only and never expose a content snippet.
        if (match(n.title) || (!n.pin_hash && match(n.content))) {
          hits.push({ id: n.id, module: 'notes', title: n.title,
            subtitle: n.pin_hash ? tr('core.search.locked_note') : n.content?.slice(0, 60), date: n.date, url: `/notes?highlight=${n.id}` })
        }
      }
    }
    if (module === 'all' || module === 'goals') {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      for (const g of (data.goals as any[])) {
        if (match(g.name)) {
          hits.push({ id: g.id, module: 'goals', title: g.name,
            subtitle: g.state, url: `/goals/${g.id}` })
        }
      }
    }
    if (module === 'all' || module === 'books') {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      for (const b of (data.books as any[])) {
        if (match(b.title) || match(b.author)) {
          hits.push({ id: b.id, module: 'books', title: b.title,
            subtitle: b.author ?? b.status, url: `/books/${b.id}` })
        }
      }
    }
    if (module === 'all' || module === 'transactions') {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      for (const t of (data.txns as any[])) {
        if (match(t.description) || match(t.category)) {
          hits.push({ id: t.id, module: 'transactions',
            title: t.description || t.category,
            subtitle: `${t.type === 'income' ? '+' : ''}${formatNumber(Number(t.amount), { minimumFractionDigits: 2, maximumFractionDigits: 2 })} · ${t.category}`,
            date: t.date, url: `/finance?tab=transactions&date=${t.date}&highlight=${t.id}` })
        }
      }
    }
    if (module === 'all' || module === 'inbox') {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      for (const i of (data.inbox as any[])) {
        if (match(i.text)) {
          hits.push({ id: i.id, module: 'inbox', title: i.text,
            subtitle: i.processed ? tr('core.search.status_processed') : tr('core.search.status_pending'), url: `/inbox?highlight=${i.id}` })
        }
      }
    }

    return hits.slice(0, 50)
  }, [query, module, data, tr, formatNumber])

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-display text-text">{tr('core.search.title')}</h1>

      {/* Search input */}
      <div className="relative">
        <Search size={18} className="absolute left-4 top-1/2 -translate-y-1/2 text-text-muted" />
        <input
          aria-label={tr('core.search.title')}
          autoFocus
          value={query}
          onChange={e => setQuery(e.target.value)}
          placeholder={tr('core.search.placeholder')}
          className="selectable w-full bg-surface border border-border rounded-xl pl-11 pr-10 py-3 text-text placeholder-text-muted focus:border-accent"
        />
        {query && (
          <button type="button" aria-label={tr('core.search.clear')} onClick={() => setQuery('')}
            className="absolute right-2 top-1/2 -translate-y-1/2 text-text-muted hover:text-text min-h-11 min-w-11 flex items-center justify-center focus-visible:outline-2 focus-visible:outline-accent rounded-lg">
            <X size={16} />
          </button>
        )}
      </div>

      {/* Module filter */}
      <div className="flex gap-2 overflow-x-auto pb-1 scrollbar-none">
        {MODULES.map(m => (
          <button key={m.value} type="button" aria-pressed={module === m.value} onClick={() => setModule(m.value)}
            className={`flex-shrink-0 px-3 py-2 rounded-full text-xs font-medium border transition-colors ${
              module === m.value
                ? 'bg-accent/15 border-accent/40 text-accent'
                : 'bg-surface-2 border-border text-text-muted hover:text-text'
            }`}>
            {tr(m.labelKey)}
          </button>
        ))}
      </div>

      {/* Results */}
      {!query ? (
        <div className="py-12 text-center">
          <Search size={32} className="text-text-muted mx-auto mb-3 opacity-40" />
          <p className="text-sm text-text-muted">{tr('core.search.hint')}</p>
        </div>
      ) : results.length === 0 ? (
        <div className="py-12 text-center">
          <p role="status" className="text-sm text-text-muted">{tr('core.search.no_results', { query })}</p>
        </div>
      ) : (
        <div className="space-y-2">
          <p role="status" className="text-xs text-text-muted px-1">{tr('core.search.results_count', { count: results.length })}</p>
          {results.map(r => (
            <button key={r.id} onClick={() => navigate(r.url)}
              className="w-full flex items-start gap-3 p-3 bg-surface border border-border rounded-xl hover:border-accent/30 hover:bg-accent/5 transition-all text-left">
              <div className={`w-7 h-7 rounded-lg flex items-center justify-center flex-shrink-0 mt-0.5 ${MODULE_COLORS[r.module]}`}>
                {MODULE_ICONS[r.module]}
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium text-text truncate">{r.title}</p>
                {r.subtitle && <p className="text-xs text-text-muted truncate mt-0.5">{r.subtitle}</p>}
                {r.date && <p className="text-xs text-text-muted mt-1">{formatDate(new Date(r.date + 'T12:00:00'), { day: 'numeric', month: 'short', year: 'numeric' })}</p>}
              </div>
              <span className="text-xs text-text-muted flex-shrink-0 mt-0.5">{tr(`core.search.module_${r.module}`)}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
