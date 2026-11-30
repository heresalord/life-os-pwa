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
import { useSyncStore } from '../../store/useSyncStore'
import { useDb } from '../../db/DbContext'
import { exportAllDataToJson } from '../../lib/exportUtils'
import { useTranslation } from '../../i18n'
import { useConversationsQuery } from '../../hooks/useConversationsQuery'
import { WeeklyRecapModal } from '../../components/dashboard/WeeklyRecapModal'
import { ConfirmDialog } from '../../components/ConfirmDialog'

// All modules — order determines display order in the grid.
// Each module carries its own accent color (Phase 17) so the icon tiles
// in the "More Modules" / "Pinned in Nav" lists are visually distinct.
const ALL_MODULES = [
  { key: 'home',     to: '/',         icon: LayoutDashboard, label: 'Home',      color: '#6366f1' },
  { key: 'day',      to: '/day',      icon: Heart,           label: 'Daily Log', color: '#f59e0b' },
  { key: 'tasks',    to: '/tasks',    icon: CheckSquare,     label: 'Tasks',     color: '#10b981' },
  { key: 'finance',  to: '/finance',  icon: DollarSign,      label: 'Finance',   color: '#3b82f6' },
  { key: 'goals',    to: '/goals',    icon: Target,          label: 'Goals',     color: '#8b5cf6' },
  { key: 'projects', to: '/projects', icon: Briefcase,       label: 'Projects',  color: '#f97316' },
  { key: 'books',    to: '/books',    icon: BookOpen,        label: 'Books',     color: '#ec4899' },
  { key: 'agenda',   to: '/agenda',   icon: CalendarDays,    label: 'Agenda',    color: '#14b8a6' },
  { key: 'inbox',    to: '/inbox',    icon: Inbox,           label: 'Inbox',     color: '#ef4444' },
  { key: 'notes',    to: '/notes',    icon: FileText,        label: 'Notes',     color: '#84cc16' },
  { key: 'search',   to: '/search',   icon: Search,          label: 'Search',    color: '#64748b' },
]

export function MorePage() {
  const navigate = useNavigate()
  const { profile, signOut } = useAuth()
  const db = useDb()
  const { navItems } = useAppStore()
  const { pendingCount, blockedCount } = useSyncStore()
  const unsyncedCount = pendingCount + blockedCount
  const { t } = useTranslation()
  const [recapOpen, setRecapOpen] = useState(false)
  const { totalUnreadCount } = useConversationsQuery()

  const displayName = profile?.display_name || 'You'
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
          <p className="text-sm font-semibold text-text">Weekly Recap</p>
          <p className="text-xs text-text-muted">Review last week's highlights</p>
        </div>
        <ChevronRight size={16} className="text-text-muted flex-shrink-0" />
      </button>

      {/* Routines quick launch */}
      <section className="space-y-2">
        <h2 className="text-[11px] font-bold text-text-muted uppercase tracking-widest px-1">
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
          <h2 className="text-[11px] font-bold text-text-muted uppercase tracking-widest px-1">
            {t('more.more_modules', 'More Modules')}
          </h2>
          <div className="bg-surface border border-border rounded-2xl overflow-hidden divide-y divide-border">
            {others.map(({ key, to, icon: Icon, label, color }) => (
              <button
                key={key}
                onClick={() => go(to)}
                className="w-full flex items-center gap-3 px-4 py-4 hover:bg-surface-2 press-row transition-colors text-left"
              >
                <div className="w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0" style={{ backgroundColor: color }}>
                  <Icon size={18} className="text-white" />
                </div>
                <span className="text-sm font-medium text-text flex-1">{t(`nav.${key}`, label)}</span>
                <ChevronRight size={15} className="text-text-muted" />
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Nav modules — already pinned */}
      <section className="space-y-2">
        <h2 className="text-[11px] font-bold text-text-muted uppercase tracking-widest px-1">
          {t('more.pinned', 'Pinned in Nav')}
        </h2>
        <div className="bg-surface border border-accent/20 rounded-2xl overflow-hidden divide-y divide-border">
          {pinned.map(({ key, to, icon: Icon, label, color }) => (
            <button
              key={key}
              onClick={() => go(to)}
              className="w-full flex items-center gap-3 px-4 py-4 hover:bg-accent/5 press-row transition-colors text-left"
            >
              <div className="w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0" style={{ backgroundColor: color }}>
                <Icon size={18} className="text-white" />
              </div>
              <span className="text-sm font-medium text-text flex-1">{t(`nav.${key}`, label)}</span>
              <ChevronRight size={15} className="text-accent/60" />
            </button>
          ))}
        </div>
      </section>

      {/* Settings + Sign out */}
      <section className="space-y-2">
        <h2 className="text-[11px] font-bold text-text-muted uppercase tracking-widest px-1">
          {t('more.account', 'Account')}
        </h2>
        <div className="bg-surface border border-border rounded-2xl overflow-hidden divide-y divide-border">
          <button
            onClick={() => go('/messages')}
            className="w-full flex items-center gap-3 px-4 py-4 hover:bg-surface-2 press-row transition-colors text-left"
          >
            <MessageSquare size={17} className="text-[#007AFF] flex-shrink-0" />
            <span className="text-sm font-medium text-text flex-1">Messages</span>
            {totalUnreadCount > 0 && (
              <span className="px-2 py-0.5 text-xs font-semibold rounded-full bg-[#007AFF] text-white">
                {totalUnreadCount}
              </span>
            )}
            <ChevronRight size={15} className="text-text-muted" />
          </button>
          <button
            onClick={() => go('/friends')}
            className="w-full flex items-center gap-3 px-4 py-4 hover:bg-surface-2 press-row transition-colors text-left"
          >
            <Users size={17} className="text-accent flex-shrink-0" />
            <span className="text-sm font-medium text-text flex-1">Friends & Social</span>
            <ChevronRight size={15} className="text-text-muted" />
          </button>
          <button
            onClick={() => go('/trash')}
            className="w-full flex items-center gap-3 px-4 py-4 hover:bg-surface-2 press-row transition-colors text-left"
          >
            <Trash2 size={17} className="text-text-secondary flex-shrink-0" />
            <span className="text-sm font-medium text-text flex-1">Trash</span>
            <ChevronRight size={15} className="text-text-muted" />
          </button>
          <button
            onClick={() => go('/settings')}
            className="w-full flex items-center gap-3 px-4 py-4 hover:bg-surface-2 press-row transition-colors text-left"
          >
            <Settings size={17} className="text-text-secondary flex-shrink-0" />
            <span className="text-sm font-medium text-text flex-1">{t('settings.title', 'Settings')}</span>
            <ChevronRight size={15} className="text-text-muted" />
          </button>
          <button
            onClick={() => setSignOutOpen(true)}
            className="w-full flex items-center gap-3 px-4 py-4 hover:bg-danger/5 press-row transition-colors text-left"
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
        title={unsyncedCount > 0 ? 'Unsynced changes on this device' : 'Sign out?'}
        description={
          unsyncedCount > 0
            ? `You have ${unsyncedCount} unsynced change(s) (${pendingCount} pending, ${blockedCount} blocked) that have not been saved to the cloud yet. Export a backup first so you don't lose them.`
            : "You'll be signed out of your account. Your data is safely synced."
        }
        confirmLabel={unsyncedCount > 0 ? 'Sign Out Anyway' : 'Sign Out'}
        variant={unsyncedCount > 0 ? 'danger' : 'default'}
        secondaryAction={
          unsyncedCount > 0
            ? { label: 'Export Backup First', onClick: () => void exportAllDataToJson(db) }
            : undefined
        }
        onConfirm={signOut}
      />
    </div>
  )
}
