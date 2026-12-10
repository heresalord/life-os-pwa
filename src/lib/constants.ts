import {
  Heart, CheckSquare, DollarSign, Target, Briefcase,
  BookOpen, CalendarDays, Inbox, FileText, Search, MessageSquare
} from 'lucide-react'

export const ALL_NAV_OPTIONS = [
  { key: 'day',      to: '/day',      icon: Heart,        label: 'Daily Log', labelKey: 'nav.day' },
  { key: 'tasks',    to: '/tasks',    icon: CheckSquare,  label: 'Tasks', labelKey: 'nav.tasks' },
  { key: 'finance',  to: '/finance',  icon: DollarSign,   label: 'Finance', labelKey: 'nav.finance' },
  { key: 'goals',    to: '/goals',    icon: Target,       label: 'Goals', labelKey: 'nav.goals' },
  { key: 'projects', to: '/projects', icon: Briefcase,    label: 'Projects', labelKey: 'nav.projects' },
  { key: 'books',    to: '/books',    icon: BookOpen,     label: 'Books', labelKey: 'nav.books' },
  { key: 'agenda',   to: '/agenda',   icon: CalendarDays, label: 'Agenda', labelKey: 'nav.agenda' },
  { key: 'inbox',    to: '/inbox',    icon: Inbox,        label: 'Inbox', labelKey: 'nav.inbox' },
  { key: 'notes',    to: '/notes',    icon: FileText,     label: 'Notes', labelKey: 'nav.notes' },
  { key: 'search',   to: '/search',   icon: Search,       label: 'Search', labelKey: 'nav.search' },
  { key: 'messages', to: '/messages', icon: MessageSquare, label: 'Messages', labelKey: 'shell.nav.messages' },
]

export const ROUTES_WITH_ADD_ACTION = new Set([
  '/',
  '/day',
  '/tasks',
  '/finance',
  '/goals',
  '/projects',
  '/books',
  '/agenda',
  '/notes',
])
