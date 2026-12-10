import React from 'react'
import { NavLink, useNavigate, useLocation } from 'react-router-dom'
import {
  LayoutDashboard, Search, Clock, Plus,
} from 'lucide-react'
import { useAuth } from '../../hooks/useAuth'
import { useAppStore } from '../../store/useAppStore'
import { useRecoveryKeyStatus } from '../../hooks/useRecoveryKeyStatus'
import { hapticLight } from '../../lib/haptics'
import { ContextualFAB } from './ContextualFAB'
import { QuickCaptureModal } from '../inbox/QuickCaptureModal'
import { InstallBanner } from './InstallBanner'
import { DesktopSidebar } from './DesktopSidebar'
import { DesktopTopbar } from './DesktopTopbar'
import { NotificationCenter } from '../notifications/NotificationCenter'
import { useNavSync } from '../../hooks/useNavSync'
import { useWidgetSync } from '../../hooks/useWidgetSync'
import { useTranslation } from '../../i18n'
import { ErrorBoundary } from '../ErrorBoundary'
import clsx from 'clsx'

import { ALL_NAV_OPTIONS } from '../../lib/constants'

const HOME_NAV = { key: 'home', to: '/', icon: LayoutDashboard, label: 'Home', labelKey: 'nav.home' }

/**
 * Route order used to determine slide direction.
 * Lower index = further left. Navigating to a higher index = slide from right.
 */
const ROUTE_ORDER = ['/', '/day', '/tasks', '/finance', '/goals', '/projects', '/books', '/agenda', '/inbox', '/notes', '/search', '/more', '/profile', '/settings']

function getRouteIndex(pathname: string): number {
  const idx = ROUTE_ORDER.indexOf(pathname)
  return idx === -1 ? 999 : idx
}

interface AppShellProps { children: React.ReactNode }

export function AppShell({ children }: AppShellProps) {
  const { profile } = useAuth()
  const { selectedDate, timezone, navItems } = useAppStore()
  const navigate = useNavigate()
  const location = useLocation()
  const { t, formatDate } = useTranslation()
  const [quickCaptureOpen, setQuickCaptureOpen] = React.useState(false)

  // Track previous pathname to determine slide direction
  const prevPathnameRef = React.useRef(location.pathname)
  const [pageKey, setPageKey] = React.useState(location.pathname)
  const [slideClass, setSlideClass] = React.useState('page-enter')

  useNavSync()
  useWidgetSync()

  const dynamicNav = [
    HOME_NAV,
    ...navItems
      .map(key => ALL_NAV_OPTIONS.find(o => o.key === key))
      .filter(Boolean) as typeof ALL_NAV_OPTIONS,
  ]

  React.useEffect(() => {
    const prev = prevPathnameRef.current
    const next = location.pathname

    if (prev !== next) {
      const prevIdx = getRouteIndex(prev)
      const nextIdx = getRouteIndex(next)

      // On mobile, use directional slides. Desktop always fades (via @media in CSS).
      if (nextIdx > prevIdx) {
        setSlideClass('page-slide-right')
      } else if (nextIdx < prevIdx) {
        setSlideClass('page-slide-left')
      } else {
        setSlideClass('page-enter')
      }

      setPageKey(next)
      prevPathnameRef.current = next
    }
  }, [location.pathname])

  const today = new Date().toLocaleDateString('en-CA', { timeZone: timezone })
  const isTimeTravel = selectedDate !== today

  const displayName = profile?.display_name || t('shell.nav.you')
  const initials = displayName.slice(0, 2).toUpperCase()
  const { isVerified: isRecoveryVerified } = useRecoveryKeyStatus()

  // Translate nav label using JSON keys; fall back to the English label
  const navLabel = (key: string, fallback: string) =>
    t(`nav.${key}`, fallback)
  const parseDay = (value: string) => {
    const [y, m, d] = value.split('-').map(Number)
    return new Date(y, (m || 1) - 1, d || 1)
  }

  return (
    <div className="flex flex-col md:flex-row min-h-screen bg-bg">

      <DesktopSidebar />

      <div className="flex flex-col flex-1 min-w-0">

        {/* ── Mobile header ─────────────────────────────────────────────── */}
        <header
          className="md:hidden sticky z-30 bg-bg border-b border-border"
          style={{ 
            paddingTop: 'env(safe-area-inset-top)',
            top: 0,
          }}
        >
          <div className="max-w-2xl mx-auto px-3 h-12 flex items-center justify-between gap-2">

            {/* Left: date picker */}
            <div className="relative group shrink-0">
              <input
                type="date"
                aria-label={t('shell.nav.choose_date')}
                value={selectedDate}
                onChange={(e) => useAppStore.getState().setSelectedDate(e.target.value)}
                className="absolute inset-0 opacity-0 cursor-pointer w-full h-full z-10"
              />
              <span className="inline-flex h-9 items-center whitespace-nowrap rounded-full border border-border/70 bg-surface/70 px-3 text-[13px] text-text-secondary font-medium group-hover:text-accent transition-colors">
                {formatDate(parseDay(selectedDate), { weekday: 'short', month: 'short', day: 'numeric' })}
              </span>
            </div>

            {/* Right: actions */}
            <div className="flex items-center gap-0.5 shrink-0">
              <ErrorBoundary inline>
                <NotificationCenter />
              </ErrorBoundary>

              <button
                onClick={() => navigate('/search')}
                className="w-10 h-10 flex items-center justify-center rounded-full text-text-secondary hover:text-text hover:bg-surface-2 transition-colors"
                aria-label={t('common.search')}
              >
                <Search size={19} />
              </button>

              <button
                onClick={() => { hapticLight(); setQuickCaptureOpen(true) }}
                className="w-10 h-10 flex items-center justify-center rounded-full text-text-secondary hover:text-text hover:bg-surface-2 transition-colors"
                aria-label={t('shell.nav.quick_capture')}
                title={t('shell.nav.quick_capture')}
              >
                <Plus size={19} />
              </button>

              {/* Avatar → /more (Profile, Settings, Routines, and Modules) */}
              <button
                onClick={() => navigate('/more')}
                className="w-10 h-10 flex items-center justify-center rounded-full"
                aria-label={t('shell.nav.profile_and_more')}
              >
                <div className="relative w-8 h-8 rounded-full bg-accent/20 border border-accent/40 flex items-center justify-center text-accent text-xs font-semibold hover:bg-accent/30 transition-colors">
                  {initials}
                  {!isRecoveryVerified && (
                    <span className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-warning ring-2 ring-bg animate-pulse" />
                  )}
                </div>
              </button>
            </div>
          </div>
        </header>

        <DesktopTopbar />

        {/* Time-travel banner */}
        {isTimeTravel && (
          <div className="bg-timetravel/15 border-b border-timetravel/30 px-4 py-2 flex items-center justify-between">
            <span className="flex items-center gap-2 text-xs text-timetravel font-medium">
              <Clock size={14} aria-hidden="true" /> {t('shell.nav.viewing_date', { date: formatDate(parseDay(selectedDate), { dateStyle: 'long' }) })}
            </span>
            <button
              onClick={() => useAppStore.getState().resetToToday()}
              className="text-xs text-timetravel underline hover:no-underline min-h-[44px] px-2 -my-2"
            >
              {t('common.back_to_today')}
            </button>
          </div>
        )}

        <main className={clsx(
          'flex-1 w-full px-4 py-3 pb-28 overflow-x-hidden',
          'max-w-2xl mx-auto',
          'md:max-w-none md:mx-0 md:pb-6 md:px-6 md:py-6',
        )}>
          <div key={pageKey} className={slideClass}>
            {children}
          </div>
        </main>
      </div>

      <div className="md:hidden">
        <ContextualFAB />
      </div>

      <QuickCaptureModal open={quickCaptureOpen} onOpenChange={setQuickCaptureOpen} />

      <InstallBanner />

      {/* ── Mobile bottom nav ─────────────────────────────────────────── */}
      <nav
        aria-label={t('shell.nav.primary')}
        className="md:hidden fixed bottom-0 left-0 right-0 z-30 bg-bg border-t border-border"
        style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
      >
        <div className="max-w-2xl mx-auto flex items-center justify-around h-[60px]">
          {dynamicNav.map(({ to, icon: Icon, label, key }) => (
            <NavLink
              key={key}
              to={to}
              end={to === '/'}
              onClick={() => void hapticLight()}
              className={({ isActive }) =>
                clsx(
                  'relative flex flex-col items-center gap-0.5 py-1 px-1 sm:px-2 flex-1 min-w-0 justify-center transition-all duration-200 min-h-11',
                  isActive
                    ? 'text-accent font-semibold'
                    : 'text-text-muted hover:text-text-secondary'
                )
              }
            >
              {({ isActive }) => (
                <>
                  {isActive && (
                    <span className="absolute top-0 w-7 h-0.5 rounded-full bg-accent shadow-[0_0_8px_var(--theme-accent-glow)]" />
                  )}
                  <Icon
                    size={21}
                    strokeWidth={isActive ? 2.5 : 1.75}
                    className={clsx('flex-shrink-0 transition-transform duration-200', isActive && 'scale-110')}
                  />
                  <span className={clsx('text-xs leading-tight truncate max-w-full px-0.5 text-center', isActive ? 'text-accent' : 'text-text-muted')}>
                    {navLabel(key, label)}
                  </span>
                </>
              )}
            </NavLink>
          ))}
        </div>
      </nav>
    </div>
  )
}
