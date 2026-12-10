import { useLocation, useNavigate } from 'react-router-dom'
import { Sun, Moon, Search, Settings, LogOut, Plus, Zap, User } from 'lucide-react'
import React, { useState } from 'react'
import { useAppStore } from '../../store/useAppStore'
import { useAuth } from '../../hooks/useAuth'
import { useTranslation } from '../../i18n'
import { useRecoveryKeyStatus } from '../../hooks/useRecoveryKeyStatus'
import { NavLink } from 'react-router-dom'
import { NotificationCenter } from '../notifications/NotificationCenter'
import { CalendarDays, Inbox, FileText } from 'lucide-react'
import { ErrorBoundary } from '../ErrorBoundary'
import { QuickCaptureModal } from '../inbox/QuickCaptureModal'
import { ROUTES_WITH_ADD_ACTION } from '../../lib/constants'

const pathTitleMap: Record<string, string> = {
  '/':         'shell.topbar.dashboard',
  '/tasks':    'shell.topbar.tasks',
  '/finance':  'shell.topbar.finance',
  '/goals':    'shell.topbar.goals',
  '/books':    'shell.topbar.books',
  '/agenda':   'shell.topbar.agenda',
  '/inbox':    'shell.topbar.inbox',
  '/notes':    'shell.topbar.notes',
  '/messages': 'shell.nav.messages',
  '/search':   'shell.topbar.search_workspace',
  '/settings': 'settings.title',
  '/day':      'shell.nav.daily_log',
  '/day/history': 'shell.topbar.wellbeing_history',
}

const secondaryNav = [
  { to: '/agenda', icon: CalendarDays, labelKey: 'nav.agenda' },
  { to: '/inbox',  icon: Inbox,        labelKey: 'nav.inbox'  },
  { to: '/notes',  icon: FileText,     labelKey: 'nav.notes'  },
]

export function DesktopTopbar() {
  const location = useLocation()
  const { t, formatDate } = useTranslation()
  const navigate = useNavigate()
  const { selectedDate } = useAppStore()
  const { profile, signOut } = useAuth()
  const [menuOpen, setMenuOpen] = useState(false)
  const [quickCaptureOpen, setQuickCaptureOpen] = useState(false)
  const closeMenuOnEscape = (e: React.KeyboardEvent) => { if (e.key === 'Escape') setMenuOpen(false) }

  const titleKey = pathTitleMap[location.pathname]
  const title = titleKey
    ? t(titleKey)
    : location.pathname.startsWith('/books/author/')
      ? t('shell.topbar.author_profile')
      : location.pathname.startsWith('/books/')
        ? t('shell.topbar.book_details')
        : 'Kairo'

  const hour = new Date().getHours()
  const greeting = t(hour < 12 ? 'shell.topbar.greeting_morning' : hour < 18 ? 'shell.topbar.greeting_afternoon' : 'shell.topbar.greeting_evening')

  const displayName = profile?.display_name || t('shell.nav.you')
  const initials = displayName.slice(0, 2).toUpperCase()

  const { isVerified: isRecoveryVerified } = useRecoveryKeyStatus()

  return (
    <header
      className="hidden md:flex h-14 items-center justify-between px-5 bg-bg border-b border-border sticky z-30 flex-shrink-0"
      style={{ top: 0 }}
    >

      {/* Left: page title + greeting */}
      <div className="flex items-center gap-3 min-w-0">
        <h1 className="text-xl font-display text-text font-semibold tracking-tight truncate">{title}</h1>
        <div className="hidden xl:block h-4 w-px bg-border flex-shrink-0" />
        <span className="hidden xl:flex items-center gap-2 text-xs text-text-secondary font-medium whitespace-nowrap">
          <span className="text-accent">✦</span>
          {t('shell.topbar.make_today_count')} · {greeting}
        </span>
      </div>

      {/* Right: quick actions + notifications + search + avatar */}
      <div className="flex items-center gap-3 flex-shrink-0">

        {/* Quick-access routine buttons — icon-only from md, labeled from lg */}
        <div className="flex gap-2">
          <button
            onClick={() => navigate('/day?guided=morning')}
            title={t('shell.topbar.morning_routine')}
            aria-label={t('shell.topbar.morning_routine')}
            className="text-xs px-2.5 h-9 bg-warning/10 text-warning border border-warning/20 rounded-full hover:bg-warning/20 transition-all font-medium flex items-center gap-1"
          >
            <Sun size={12} />
            <span className="hidden lg:inline">{t('more.morning')}</span>
          </button>
          <button
            onClick={() => navigate('/day?guided=evening')}
            title={t('shell.topbar.evening_review')}
            aria-label={t('shell.topbar.evening_review')}
            className="text-xs px-2.5 h-9 bg-info/10 text-info border border-info/20 rounded-full hover:bg-info/20 transition-all font-medium flex items-center gap-1"
          >
            <Moon size={12} />
            <span className="hidden lg:inline">{t('shell.topbar.review')}</span>
          </button>
        </div>

        {/* Selected date chip — abbreviated from md, full from lg */}
        <div className="flex items-center gap-2 text-xs text-text-muted font-medium bg-surface px-2 lg:px-3 py-2 rounded-lg border border-border whitespace-nowrap">
          <span className="w-1.5 h-1.5 rounded-full bg-accent inline-block flex-shrink-0" />
          <span className="hidden lg:inline">{formatDate(new Date(selectedDate + 'T12:00:00'), { weekday: 'long', month: 'short', day: 'numeric' })}</span>
          <span className="lg:hidden">{formatDate(new Date(selectedDate + 'T12:00:00'), { month: 'short', day: 'numeric' })}</span>
        </div>

        {/* Notification center */}
        <ErrorBoundary inline>
          <NotificationCenter />
        </ErrorBoundary>

        {/* Search button */}
        <button
          onClick={() => navigate('/search')}
          className="w-11 h-11 flex items-center justify-center text-text-secondary hover:text-text transition-colors rounded-lg hover:bg-surface-2"
          aria-label={t('common.search')}
          title={t('shell.topbar.search_shortcut')}
        >
          <Search size={17} />
        </button>

        {/* Contextual add — triggers the current page's add modal */}
        {ROUTES_WITH_ADD_ACTION.has(location.pathname) && (
          <button
            onClick={() => useAppStore.getState().triggerHeaderAdd()}
            className="w-10 h-10 flex items-center justify-center bg-accent/10 text-accent hover:bg-accent/20 transition-colors rounded-full border border-accent/20"
            aria-label={t('shell.nav.add_item')}
            title={t('shell.nav.add_item')}
          >
            <Plus size={17} />
          </button>
        )}

        {/* Quick capture — always available, opens inbox modal */}
        <button
          onClick={() => setQuickCaptureOpen(true)}
          className="w-11 h-11 flex items-center justify-center text-text-secondary hover:text-text transition-colors rounded-lg hover:bg-surface-2"
          aria-label={t('shell.topbar.quick_capture_inbox')}
          title={t('shell.topbar.quick_capture_to_inbox')}
        >
          <Zap size={16} />
        </button>

        {/* Avatar + dropdown */}
        <div className="relative" onKeyDown={closeMenuOnEscape}>
          <button
            onClick={() => setMenuOpen(v => !v)}
            className="relative w-10 h-10 rounded-full bg-accent/20 border border-accent/40 flex items-center justify-center text-accent text-xs font-semibold hover:bg-accent/30 transition-colors"
            aria-label={t('shell.topbar.account_menu')}
            aria-haspopup="menu"
            aria-expanded={menuOpen}
          >
            {initials}
            {!isRecoveryVerified && (
              <span className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-warning ring-2 ring-bg animate-pulse" />
            )}
          </button>

          {menuOpen && (
            <>
              <div className="fixed inset-0 z-40" onClick={() => setMenuOpen(false)} />
              <div role="menu" className="absolute right-0 top-12 z-50 w-64 max-w-[calc(100vw-2rem)] bg-surface border border-border rounded-xl shadow-xl overflow-hidden">
                <div className="px-4 py-3 border-b border-border">
                  <p className="text-sm text-text font-medium truncate">{displayName}</p>
                  <p className="text-xs text-text-muted truncate">{profile?.timezone}</p>
                </div>
                {!isRecoveryVerified && (
                  <NavLink
                    to="/settings"
                    onClick={() => setMenuOpen(false)}
                    className="block px-3 py-2 mx-2 my-2 bg-warning/10 border border-warning/25 rounded-lg text-xs text-warning hover:bg-warning/20 transition-colors"
                  >
                    <p className="font-bold">{t('shell.topbar.backup_recovery_key')}</p>
                    <p className="text-xs text-text-muted mt-0.5">{t('shell.topbar.protect_account')}</p>
                  </NavLink>
                )}
                <nav className="py-1">
                  {secondaryNav.map(({ to, icon: Icon, labelKey }) => (
                    <NavLink key={to} to={to} onClick={() => setMenuOpen(false)}
                      className="flex items-center gap-3 px-4 py-2 min-h-[44px] text-sm text-text-secondary hover:text-text hover:bg-surface-2 transition-colors">
                      <Icon size={15} />
                      {t(labelKey)}
                    </NavLink>
                  ))}
                  <div className="border-t border-border my-1" />
                  <NavLink to="/profile" onClick={() => setMenuOpen(false)}
                    className="flex items-center gap-3 px-4 py-2 min-h-[44px] text-sm text-text-secondary hover:text-text hover:bg-surface-2 transition-colors">
                    <User size={15} />
                    {t('shell.topbar.profile')}
                  </NavLink>
                  <NavLink to="/settings" onClick={() => setMenuOpen(false)}
                    className="flex items-center justify-between px-4 py-2 min-h-[44px] text-sm text-text-secondary hover:text-text hover:bg-surface-2 transition-colors">
                    <div className="flex items-center gap-3">
                      <Settings size={15} />
                      {t('settings.title')}
                    </div>
                    {!isRecoveryVerified && (
                      <span className="w-2 h-2 rounded-full bg-warning animate-pulse" />
                    )}
                  </NavLink>
                  <button
                    onClick={() => { signOut(); setMenuOpen(false) }}
                    className="w-full flex items-center gap-3 px-4 py-2 min-h-[44px] text-sm text-danger hover:bg-danger/10 transition-colors"
                  >
                    <LogOut size={15} />
                    {t('more.sign_out')}
                  </button>
                </nav>
              </div>
            </>
          )}
        </div>
      </div>
      <QuickCaptureModal open={quickCaptureOpen} onOpenChange={setQuickCaptureOpen} />
    </header>
  )
}
