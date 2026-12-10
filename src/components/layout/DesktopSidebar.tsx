import { NavLink } from 'react-router-dom'
import {
  LayoutDashboard, CheckSquare, DollarSign, Target, BookOpen,
  CalendarDays, Inbox, FileText, Search, Settings, LogOut, Heart,
  Briefcase, PanelLeftClose, PanelLeftOpen, MessageSquare
} from 'lucide-react'
import { useAuth } from '../../hooks/useAuth'
import { useAppStore } from '../../store/useAppStore'
import { useRecoveryKeyStatus } from '../../hooks/useRecoveryKeyStatus'
import { useTranslation } from '../../i18n'
import clsx from 'clsx'

const navGroups = [
  {
    titleKey: 'shell.sidebar.core',
    items: [
      { to: '/',        icon: LayoutDashboard, labelKey: 'nav.home'      },
      { to: '/day',     icon: Heart,           labelKey: 'shell.nav.daily_log' },
      { to: '/tasks',   icon: CheckSquare,     labelKey: 'nav.tasks'     },
      { to: '/finance', icon: DollarSign,      labelKey: 'nav.finance'   },
      { to: '/goals',   icon: Target,          labelKey: 'nav.goals'     },
      { to: '/projects',icon: Briefcase,       labelKey: 'nav.projects'  },
      { to: '/books',   icon: BookOpen,        labelKey: 'nav.books'     },
    ]
  },
  {
    titleKey: 'shell.sidebar.focus',
    items: [
      { to: '/agenda', icon: CalendarDays, labelKey: 'nav.agenda' },
      { to: '/inbox',  icon: Inbox,        labelKey: 'nav.inbox'  },
      { to: '/notes',  icon: FileText,     labelKey: 'nav.notes'  },
      { to: '/messages', icon: MessageSquare, labelKey: 'shell.nav.messages' },
    ]
  }
]

export function DesktopSidebar() {
  const { profile, signOut } = useAuth()
  const { t, formatDate } = useTranslation()
  const { selectedDate, sidebarPinnedOpen, setSidebarPinnedOpen } = useAppStore()

  const displayName = profile?.display_name || t('shell.nav.you')
  const selectedDay = new Date(selectedDate + 'T12:00:00')
  const initials = displayName.slice(0, 2).toUpperCase()

  // Whether labels/full-width content should show at the md breakpoint too,
  // not just lg. At lg+ this is always effectively true regardless of the flag.
  const pinned = sidebarPinnedOpen
  const labelClass = pinned ? 'block' : 'hidden lg:block'
  const flexLabelClass = pinned ? 'flex' : 'hidden lg:flex'
  const inlineLabelClass = pinned ? 'inline' : 'hidden lg:inline'
  const tooltipClass = pinned ? 'lg:hidden hidden' : 'lg:hidden'

  const { isVerified: isRecoveryVerified } = useRecoveryKeyStatus()

  return (
    <aside
      className={clsx(
        'hidden md:flex flex-col sticky bg-surface border-r border-border flex-shrink-0 transition-all duration-300 z-40',
        pinned ? 'w-60' : 'w-16 lg:w-60'
      )}
      style={{ top: 0, height: '100dvh' }}
    >
      {/* Brand header */}
      <div className={clsx('h-14 flex items-center px-4 border-b border-border', pinned ? 'lg:px-6 justify-between' : 'lg:px-6 justify-center lg:justify-between')}>
        <div className={clsx('flex-col leading-tight', flexLabelClass)}>
          <span className="text-xs text-text-muted font-body uppercase tracking-widest">Kairo</span>
          <span className="text-sm font-semibold text-text">{t('shell.sidebar.workspace')}</span>
        </div>
        <div className="flex items-center gap-2">
          <div className="relative flex items-center justify-center lg:block">
            <input
              type="date"
              aria-label={t('shell.nav.choose_date')}
              value={selectedDate}
              onChange={(e) => useAppStore.getState().setSelectedDate(e.target.value)}
              className="absolute inset-0 opacity-0 cursor-pointer w-full h-full z-10"
            />
            <span className="text-xs text-text-secondary hover:text-accent font-medium transition-colors flex items-center gap-1 cursor-pointer">
              <span className={inlineLabelClass}>{formatDate(selectedDay, { month: 'short', day: 'numeric' })}</span>
              <span className={pinned ? 'hidden' : 'lg:hidden'}><CalendarDays size={14} /></span>
            </span>
          </div>
          {/* Pin toggle — only meaningful at md (below lg, the sidebar is already fully expanded) */}
          <button
            onClick={() => setSidebarPinnedOpen(!pinned)}
            title={pinned ? t('shell.sidebar.collapse') : t('shell.sidebar.expand')}
            aria-label={pinned ? t('shell.sidebar.collapse') : t('shell.sidebar.expand')}
            aria-expanded={pinned}
            className="lg:hidden p-2 min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg text-text-muted hover:text-text hover:bg-surface-2 transition-colors flex-shrink-0"
          >
            {pinned ? <PanelLeftClose size={16} /> : <PanelLeftOpen size={16} />}
          </button>
        </div>
      </div>

      {/* Nav List */}
      <div className="flex-1 py-6 overflow-y-auto px-3 space-y-6">
        {navGroups.map((group, groupIdx) => (
          <div key={group.titleKey} className="space-y-1">
            <p className={clsx('text-xs font-semibold text-text-muted uppercase tracking-widest px-3', labelClass)}>
              {t(group.titleKey)}
            </p>
            <nav className="space-y-1" aria-label={t(group.titleKey)}>
              {group.items.map(({ to, icon: Icon, labelKey }) => (
                <NavLink
                  key={to}
                  to={to}
                  end={to === '/'}
                  className={({ isActive }) =>
                    clsx(
                      'sidebar-item group relative flex items-center gap-3 px-3 h-10 rounded-xl transition-all duration-200',
                      isActive 
                        ? 'bg-accent/10 text-accent font-medium' 
                        : 'text-text-secondary hover:text-text hover:bg-surface-2'
                    )
                  }
                  title={t(labelKey)}
                  aria-label={t(labelKey)}
                >
                  <Icon size={18} />
                  <span className={clsx(labelClass, 'text-sm transition-opacity duration-300 break-words')}>{t(labelKey)}</span>
                  {/* Mini badge / label tooltip on hover for icon-only state */}
                  <span className={clsx(tooltipClass, 'absolute left-14 bg-surface border border-border text-text text-xs rounded-md px-2 py-1 opacity-0 pointer-events-none group-hover:opacity-100 transition-opacity duration-200 shadow-md whitespace-nowrap z-50')}>
                    {t(labelKey)}
                  </span>
                </NavLink>
              ))}
            </nav>
            {groupIdx < navGroups.length - 1 && (
              <div className={clsx('border-t border-border/40 my-3', labelClass)} />
            )}
          </div>
        ))}

        {/* Global Utilities group for Collapsed Sidebar */}
        <div className="border-t border-border/40 pt-4 space-y-1">
          <NavLink
            to="/search"
            className={({ isActive }) =>
              clsx(
                'sidebar-item group relative flex items-center gap-3 px-3 h-10 rounded-xl transition-all duration-200',
                isActive 
                  ? 'bg-accent/10 text-accent font-medium' 
                  : 'text-text-secondary hover:text-text hover:bg-surface-2'
              )
            }
            title={t('common.search')}
            aria-label={t('common.search')}
          >
            <Search size={18} />
            <span className={clsx(labelClass, 'text-sm')}>{t('common.search')}</span>
            <span className={clsx(tooltipClass, 'absolute left-14 bg-surface border border-border text-text text-xs rounded-md px-2 py-1 opacity-0 pointer-events-none group-hover:opacity-100 transition-opacity duration-200 shadow-md whitespace-nowrap z-50')}>
              {t('common.search')}
            </span>
          </NavLink>
          <NavLink
            to="/settings"
            className={({ isActive }) =>
              clsx(
                'sidebar-item group relative flex items-center gap-3 px-3 h-10 rounded-xl transition-all duration-200',
                isActive 
                  ? 'bg-accent/10 text-accent font-medium' 
                  : 'text-text-secondary hover:text-text hover:bg-surface-2'
              )
            }
            title={t('settings.title')}
            aria-label={isRecoveryVerified ? t('settings.title') : t('shell.sidebar.backup_key_hint')}
          >
            <div className="relative">
              <Settings size={18} />
              {!isRecoveryVerified && (
                <span className="absolute -top-1 -right-1 w-2 h-2 rounded-full bg-warning animate-pulse" />
              )}
            </div>
            <span className={clsx(labelClass, 'text-sm')}>{t('settings.title')}</span>
            {!isRecoveryVerified && (
              <span className={clsx(labelClass, 'ml-auto text-xs bg-warning/15 text-warning font-bold px-2 py-0.5 rounded-full')}>
                !
              </span>
            )}
            <span className={clsx(tooltipClass, 'absolute left-14 bg-surface border border-border text-text text-xs rounded-md px-2 py-1 opacity-0 pointer-events-none group-hover:opacity-100 transition-opacity duration-200 shadow-md whitespace-nowrap z-50')}>
              {isRecoveryVerified ? t('settings.title') : t('shell.sidebar.backup_key_hint')}
            </span>
          </NavLink>
        </div>
      </div>

      {/* Footer Profile Area */}
      <div className={clsx('p-4 border-t border-border bg-surface-2/30 flex items-center justify-between gap-3 flex-col', pinned ? 'lg:flex-row' : 'lg:flex-row')}>
        <NavLink to="/profile" className="flex items-center gap-3 group/profile-footer flex-1 min-w-0">
          <div className="relative w-8 h-8 rounded-full bg-accent/20 border border-accent/40 flex items-center justify-center text-accent text-xs font-semibold flex-shrink-0 group-hover/profile-footer:bg-accent/30 group-hover/profile-footer:border-accent/60 transition-colors">
            {initials}
            {!isRecoveryVerified && (
              <span className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-warning ring-2 ring-bg animate-pulse" />
            )}
          </div>
          <div className={clsx(flexLabelClass, 'flex-col min-w-0')}>
            <span className="text-xs text-text font-medium truncate w-28 group-hover/profile-footer:text-accent transition-colors">{displayName}</span>
          </div>
        </NavLink>
        <button
          onClick={() => signOut()}
          className="p-2 min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg text-text-muted hover:text-danger hover:bg-danger/10 transition-colors"
          title={t('shell.sidebar.sign_out')}
          aria-label={t('shell.sidebar.sign_out')}
        >
          <LogOut size={16} />
        </button>
      </div>
    </aside>
  )
}
