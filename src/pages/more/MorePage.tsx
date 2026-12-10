import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  Sun, Moon, Settings, LogOut,
  LayoutDashboard, CheckSquare, DollarSign, Target, BookOpen,
  CalendarDays, Inbox, FileText, Search, Heart, Briefcase,
  ChevronRight, Sparkles, Users, Trash2, MessageSquare,
} from 'lucide-react'
import { useAuth } from '../../hooks/useAuth'
import { useAppStore } from '../../store/useAppStore'
import { useTranslation } from '../../i18n'
import { useConversationsQuery } from '../../hooks/useConversationsQuery'
import { WeeklyRecapModal } from '../../components/dashboard/WeeklyRecapModal'
import { ConfirmDialog } from '../../components/ConfirmDialog'

// All modules — order determines display order in the grid.
// Each module carries its own accent color (Phase 17) so the icon tiles
// in the "More Modules" / "Pinned in Nav" lists are visually distinct.
const ALL_MODULES = [
  { key: 'home',     to: '/',         icon: LayoutDashboard, labelKey: 'nav.home',      color: '#6366f1' },
  { key: 'day',      to: '/day',      icon: Heart,           labelKey: 'shell.nav.daily_log', color: '#f59e0b' },
  { key: 'tasks',    to: '/tasks',    icon: CheckSquare,     labelKey: 'nav.tasks',     color: '#10b981' },
  { key: 'finance',  to: '/finance',  icon: DollarSign,      labelKey: 'nav.finance',   color: '#3b82f6' },
  { key: 'goals',    to: '/goals',    icon: Target,          labelKey: 'nav.goals',     color: '#8b5cf6' },
  { key: 'projects', to: '/projects', icon: Briefcase,       labelKey: 'nav.projects',  color: '#f97316' },
  { key: 'books',    to: '/books',    icon: BookOpen,        labelKey: 'nav.books',     color: '#ec4899' },
  { key: 'agenda',   to: '/agenda',   icon: CalendarDays,    labelKey: 'nav.agenda',    color: '#14b8a6' },
  { key: 'inbox',    to: '/inbox',    icon: Inbox,           labelKey: 'nav.inbox',     color: '#ef4444' },
  { key: 'notes',    to: '/notes',    icon: FileText,        labelKey: 'nav.notes',     color: '#84cc16' },
  { key: 'search',   to: '/search',   icon: Search,          labelKey: 'nav.search',    color: '#64748b' },
  { key: 'messages', to: '/messages', icon: MessageSquare,   labelKey: 'shell.nav.messages', color: '#007AFF' },
]

export function MorePage() {
  const navigate = useNavigate()
  const { profile, signOut } = useAuth()
  const { navItems } = useAppStore()
  const { t, formatNumber } = useTranslation()
  const [recapOpen, setRecapOpen] = useState(false)
  const { totalUnreadCount } = useConversationsQuery()

  const displayName = profile?.display_name || t('shell.nav.you')
  const initials    = displayName.slice(0, 2).toUpperCase()
  const [signOutOpen, setSignOutOpen] = useState(false)

  // Split into pinned (in bottom nav) and others
  const pinned = ALL_MODULES.filter(m => navItems.includes(m.key) || m.key === 'home')
  const others = ALL_MODULES.filter(m => !navItems.includes(m.key) && m.key !== 'home')

  const go = (to: string) => navigate(to)

  return (
    <div className="space-y-6 max-w-lg mx-auto pb-12">

      {/* Profile card */}
      <button
        onClick={() => go('/profile')}
        className="w-full flex items-center gap-4 p-4 bg-surface border border-border rounded-2xl hover:bg-surface-2 press-row transition-colors text-left"
      >
        <div className="w-12 h-12 rounded-full bg-accent/20 border-2 border-accent/40 flex items-center justify-center text-accent text-base font-bold flex-shrink-0">
          {initials}
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-text truncate">{displayName}</p>
          <p className="text-xs text-text-muted truncate">{profile?.timezone}</p>
        </div>
        <ChevronRight size={16} className="text-text-muted flex-shrink-0" />
      </button>

      {/* Weekly Recap */}
      <button
        onClick={() => setRecapOpen(true)}
        className="w-full flex items-center gap-4 p-4 bg-gradient-to-r from-violet-500/10 to-blue-500/10 border border-violet-500/20 rounded-2xl hover:from-violet-500/20 hover:to-blue-500/20 press-row transition-all text-left"
      >
        <div className="w-10 h-10 rounded-xl bg-violet-500/20 flex items-center justify-center flex-shrink-0">
          <Sparkles size={18} className="text-violet-400" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-text">{t('shell.more.weekly_recap')}</p>
          <p className="text-xs text-text-muted">{t('shell.more.weekly_recap_sub')}</p>
        </div>
        <ChevronRight size={16} className="text-text-muted flex-shrink-0" />
      </button>

      {/* Routines quick launch */}
      <section className="space-y-2">
        <h2 className="text-xs font-bold text-text-muted uppercase tracking-widest px-1">
          {t('more.routines', 'Routines')}
        </h2>
        <div className="grid grid-cols-2 gap-3">
          <button
            onClick={() => go('/day?guided=morning')}
            className="flex items-center gap-3 p-4 bg-warning/10 border border-warning/20 rounded-2xl hover:bg-warning/20 press-row transition-colors text-left"
          >
            <Sun size={20} className="text-warning flex-shrink-0" />
            <div>
              <p className="text-sm font-semibold text-text">{t('more.morning', 'Morning')}</p>
              <p className="text-xs text-text-muted">{t('more.guided_mode', 'Guided mode')}</p>
            </div>
          </button>
          <button
            onClick={() => go('/day?guided=evening')}
            className="flex items-center gap-3 p-4 bg-info/10 border border-info/20 rounded-2xl hover:bg-info/20 press-row transition-colors text-left"
          >
            <Moon size={20} className="text-info flex-shrink-0" />
            <div>
              <p className="text-sm font-semibold text-text">{t('more.evening', 'Evening')}</p>
              <p className="text-xs text-text-muted">{t('more.guided_mode', 'Guided mode')}</p>
            </div>
          </button>
        </div>
      </section>

      {/* All modules */}
      {others.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-xs font-bold text-text-muted uppercase tracking-widest px-1">
            {t('more.more_modules', 'More Modules')}
          </h2>
          <div className="bg-surface border border-border rounded-2xl overflow-hidden divide-y divide-border">
            {others.map(({ key, to, icon: Icon, labelKey, color }) => (
              <button
                key={key}
                onClick={() => go(to)}
                className="w-full flex items-center gap-3 px-4 py-4 min-h-[44px] hover:bg-surface-2 press-row transition-colors text-left"
              >
                <div className="w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0" style={{ backgroundColor: color }}>
                  <Icon size={18} className="text-white" />
                </div>
                <span className="text-sm font-medium text-text flex-1">{t(labelKey)}</span>
                {key === 'messages' && totalUnreadCount > 0 && (
                  <span className="px-2 py-0.5 text-xs font-semibold rounded-full bg-[#007AFF] text-white" aria-label={t('shell.more.unread', { count: totalUnreadCount })}>
                    {formatNumber(totalUnreadCount)}
                  </span>
                )}
                <ChevronRight size={15} className="text-text-muted" />
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Nav modules — already pinned */}
      <section className="space-y-2">
        <h2 className="text-xs font-bold text-text-muted uppercase tracking-widest px-1">
          {t('more.pinned', 'Pinned in Nav')}
        </h2>
        <div className="bg-surface border border-accent/20 rounded-2xl overflow-hidden divide-y divide-border">
          {pinned.map(({ key, to, icon: Icon, labelKey, color }) => (
            <button
              key={key}
              onClick={() => go(to)}
              className="w-full flex items-center gap-3 px-4 py-4 min-h-[44px] hover:bg-accent/5 press-row transition-colors text-left"
            >
              <div className="w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0" style={{ backgroundColor: color }}>
                <Icon size={18} className="text-white" />
              </div>
              <span className="text-sm font-medium text-text flex-1">{t(labelKey)}</span>
              {key === 'messages' && totalUnreadCount > 0 && (
                <span className="px-2 py-0.5 text-xs font-semibold rounded-full bg-[#007AFF] text-white" aria-label={t('shell.more.unread', { count: totalUnreadCount })}>
                  {formatNumber(totalUnreadCount)}
                </span>
              )}
              <ChevronRight size={15} className="text-accent/60" />
            </button>
          ))}
        </div>
      </section>

      {/* Settings + Sign out */}
      <section className="space-y-2">
        <h2 className="text-xs font-bold text-text-muted uppercase tracking-widest px-1">
          {t('more.account', 'Account')}
        </h2>
        <div className="bg-surface border border-border rounded-2xl overflow-hidden divide-y divide-border">
          <button
            onClick={() => go('/friends')}
            className="w-full flex items-center gap-3 px-4 py-4 min-h-[44px] hover:bg-surface-2 press-row transition-colors text-left"
          >
            <Users size={17} className="text-accent flex-shrink-0" />
            <span className="text-sm font-medium text-text flex-1">{t('shell.more.friends_social')}</span>
            <ChevronRight size={15} className="text-text-muted" />
          </button>
          <button
            onClick={() => go('/trash')}
            className="w-full flex items-center gap-3 px-4 py-4 min-h-[44px] hover:bg-surface-2 press-row transition-colors text-left"
          >
            <Trash2 size={17} className="text-text-secondary flex-shrink-0" />
            <span className="text-sm font-medium text-text flex-1">{t('shell.more.trash')}</span>
            <ChevronRight size={15} className="text-text-muted" />
          </button>
          <button
            onClick={() => go('/settings')}
            className="w-full flex items-center gap-3 px-4 py-4 min-h-[44px] hover:bg-surface-2 press-row transition-colors text-left"
          >
            <Settings size={17} className="text-text-secondary flex-shrink-0" />
            <span className="text-sm font-medium text-text flex-1">{t('settings.title', 'Settings')}</span>
            <ChevronRight size={15} className="text-text-muted" />
          </button>
          <button
            onClick={() => setSignOutOpen(true)}
            className="w-full flex items-center gap-3 px-4 py-4 min-h-[44px] hover:bg-danger/5 press-row transition-colors text-left"
          >
            <LogOut size={17} className="text-danger flex-shrink-0" />
            <span className="text-sm font-medium text-danger flex-1">{t('more.sign_out', 'Sign Out')}</span>
          </button>
        </div>
      </section>
      {recapOpen && <WeeklyRecapModal forceOpen onClose={() => setRecapOpen(false)} />}
      <ConfirmDialog
        open={signOutOpen}
        onOpenChange={setSignOutOpen}
        title={t('shell.more.sign_out_title')}
        description={t('shell.more.sign_out_body')}
        confirmLabel={t('more.sign_out')}
        onConfirm={signOut}
      />
    </div>
  )
}
