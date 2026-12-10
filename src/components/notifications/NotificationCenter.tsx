import { useState, useEffect, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import { useNotifications } from '../../hooks/useNotifications'
import { useConversationsQuery } from '../../hooks/useConversationsQuery'
import {
  Bell, Sun, Moon, CheckSquare, Flame, AlertTriangle,
  Trophy, CalendarDays, Check, Circle, Sparkles, X,
  FolderGit2, UserPlus, UserCheck, Share2, BookOpen, Clock, MessageSquare, ChevronRight
} from 'lucide-react'
import { isToday, isYesterday } from 'date-fns'
import { useTranslation } from '../../i18n'
import clsx from 'clsx'

// Helper to map notification type to icon and colors
const getNotificationMeta = (type: string) => {
  switch (type) {
    case 'message.received':
      return {
        icon: MessageSquare,
        bgColor: 'bg-info/10 border-info/20',
        iconColor: 'text-info'
      }
    case 'project.member_joined':
      return {
        icon: FolderGit2,
        bgColor: 'bg-primary/10 border-primary/20',
        iconColor: 'text-primary'
      }
    case 'share.invited':
      return {
        icon: UserPlus,
        bgColor: 'bg-accent/10 border-accent/20',
        iconColor: 'text-accent'
      }
    case 'friend.request_received':
      return {
        icon: UserPlus,
        bgColor: 'bg-info/10 border-info/20',
        iconColor: 'text-info'
      }
    case 'friend.request_accepted':
      return {
        icon: UserCheck,
        bgColor: 'bg-success/10 border-success/20',
        iconColor: 'text-success'
      }
    case 'note.shared':
      return {
        icon: Share2,
        bgColor: 'bg-amber-500/10 border-amber-500/20',
        iconColor: 'text-amber-500'
      }
    case 'book.recommended':
      return {
        icon: BookOpen,
        bgColor: 'bg-purple-500/10 border-purple-500/20',
        iconColor: 'text-purple-500'
      }
    case 'finance.budget_warning':
    case 'budget_alert':
      return {
        icon: AlertTriangle,
        bgColor: 'bg-danger/15 border-danger/30',
        iconColor: 'text-danger'
      }
    case 'task.reminder':
      return {
        icon: Clock,
        bgColor: 'bg-accent/10 border-accent/20',
        iconColor: 'text-accent'
      }
    case 'morning_reminder':
      return {
        icon: Sun,
        bgColor: 'bg-warning/10 border-warning/20',
        iconColor: 'text-warning'
      }
    case 'evening_reminder':
      return {
        icon: Moon,
        bgColor: 'bg-info/10 border-info/20',
        iconColor: 'text-info'
      }
    case 'task_due_today':
      return {
        icon: CheckSquare,
        bgColor: 'bg-accent/10 border-accent/20',
        iconColor: 'text-accent'
      }
    case 'task_overdue':
      return {
        icon: AlertTriangle,
        bgColor: 'bg-danger/10 border-danger/20',
        iconColor: 'text-danger'
      }
    case 'streak_alert':
      return {
        icon: Flame,
        bgColor: 'bg-orange-500/10 border-orange-500/20',
        iconColor: 'text-orange-500'
      }
    case 'goal_milestone':
      return {
        icon: Trophy,
        bgColor: 'bg-success/10 border-success/20',
        iconColor: 'text-success'
      }
    case 'savings_goal_reached':
      return {
        icon: Sparkles,
        bgColor: 'bg-success/15 border-success/35',
        iconColor: 'text-success'
      }
    case 'weekly_review':
      return {
        icon: CalendarDays,
        bgColor: 'bg-primary/10 border-primary/20',
        iconColor: 'text-primary'
      }
    default:
      return {
        icon: Bell,
        bgColor: 'bg-surface-2 border-border',
        iconColor: 'text-text-muted'
      }
  }
}

export function NotificationCenter() {
  const { t, formatRelativeTime, formatNumber } = useTranslation()
  const [isOpen, setIsOpen] = useState(false)
  const {
    notifications: allNotifications,
    markAsRead,
    markAllAsRead,
    deleteNotification,
    deleteAllNotifications
  } = useNotifications()
  const { totalUnreadCount: unreadMessages } = useConversationsQuery()
  // Unread messages surface as one synthetic item (below) driven by
  // conversation unread counts, so message.received rows are excluded
  // from the list/count to avoid double-counting. This also works if
  // the DB notification trigger is not deployed yet.
  const notifications = allNotifications.filter(n => n.type !== 'message.received')
  const unreadCount =
    notifications.filter(n => !n.read).length + unreadMessages
  const navigate = useNavigate()
  const dropdownRef = useRef<HTMLDivElement>(null)

  // Close dropdown on click outside
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setIsOpen(false)
      }
    }
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setIsOpen(false)
    }
    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside)
      document.addEventListener('keydown', handleEscape)
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside)
      document.removeEventListener('keydown', handleEscape)
    }
  }, [isOpen])

  const handleNotificationClick = async (id: string, actionUrl: string | null) => {
    setIsOpen(false)
    await markAsRead.mutateAsync(id)
    if (actionUrl) {
      navigate(actionUrl)
    }
  }

  // Group notifications by date
  const getGroup = (dateStr: string): 'today' | 'yesterday' | 'earlier' => {
    const d = new Date(dateStr)
    if (isToday(d)) return 'today'
    if (isYesterday(d)) return 'yesterday'
    return 'earlier'
  }
  const groupLabel = (group: string) =>
    group === 'today'
      ? t('common.today')
      : group === 'yesterday'
        ? t('common.yesterday')
        : t('domains.notifications.earlier')

  const grouped = notifications.reduce((acc, notif) => {
    const grp = getGroup(notif.created_at)
    if (!acc[grp]) acc[grp] = []
    acc[grp].push(notif)
    return acc
  }, {} as Record<string, typeof notifications>)

  return (
    <div className="relative" ref={dropdownRef}>
      {/* Bell Button */}
      <button
        onClick={() => setIsOpen(!isOpen)}
        aria-haspopup="dialog"
        aria-expanded={isOpen}
        className={clsx(
          "relative w-10 h-10 flex items-center justify-center rounded-full transition-all focus-visible:ring-2 focus-visible:ring-accent",
          isOpen ? "bg-surface-2 text-text" : "text-text-secondary hover:text-text hover:bg-surface-2"
        )}
        aria-label={t('domains.notifications.bellLabel', { count: unreadCount })}
        title={t('domains.notifications.title')}
      >
        <Bell size={18} strokeWidth={isOpen ? 2.25 : 1.75} />
        {unreadCount > 0 && (
          <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 flex items-center justify-center bg-danger text-xs text-bg font-bold rounded-full animate-pulse border border-bg">
            {unreadCount > 9 ? `${formatNumber(9)}+` : formatNumber(unreadCount)}
          </span>
        )}
      </button>

      {/* Notifications Panel */}
      {isOpen && (
        <>
          {/* Mobile Overlay backdrop */}
          <div className="fixed inset-0 z-40 md:hidden bg-black/40 backdrop-blur-sm" onClick={() => setIsOpen(false)} />
          
          <div role="dialog" aria-label={t('domains.notifications.title')} className="absolute right-0 mt-3 w-[calc(100vw-32px)] sm:w-96 max-w-md bg-surface/95 backdrop-blur-md border border-border rounded-2xl shadow-2xl overflow-hidden z-50 animate-in fade-in slide-in-from-top-3 duration-200 origin-top-right fixed md:absolute left-4 md:left-auto right-4 md:right-0">
            {/* Header */}
            <div className="px-4 py-3 border-b border-border flex items-center justify-between gap-2 bg-surface-2/50">
              <div className="flex items-center gap-2">
                <span className="font-semibold text-sm text-text shrink-0">{t('domains.notifications.title')}</span>
                {unreadCount > 0 && (
                  <span className="text-xs px-2 py-0.5 bg-accent/10 text-accent font-medium rounded-full whitespace-nowrap shrink-0">
                    {t('domains.notifications.unread', { count: unreadCount })}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2">
                {notifications.some(n => !n.read) ? (
                  <button
                    onClick={() => markAllAsRead.mutate()}
                    className="text-xs font-medium text-accent hover:text-accent-dim flex items-center gap-1 transition-colors min-h-11 px-1.5 rounded-lg whitespace-nowrap shrink-0"
                  >
                    <Check size={13} />
                    {t('domains.notifications.markAllRead')}
                  </button>
                ) : notifications.length > 0 ? (
                  <button
                    onClick={() => deleteAllNotifications.mutate()}
                    className="text-xs font-medium text-text-muted hover:text-danger flex items-center gap-1 transition-colors min-h-11 px-2 rounded-lg break-words text-right"
                  >
                    <X size={13} />
                    {t('domains.notifications.clearAll')}
                  </button>
                ) : null}
              </div>
            </div>

            {/* List */}
            <div className="max-h-[360px] overflow-y-auto divide-y divide-border/60">
              {notifications.length === 0 && unreadMessages === 0 ? (
                <div className="px-4 py-12 text-center space-y-2">
                  <div className="w-12 h-12 rounded-full bg-surface-2 border border-border flex items-center justify-center mx-auto text-text-muted animate-pulse">
                    <Bell size={18} />
                  </div>
                  <p className="text-xs text-text-muted font-medium">{t('domains.notifications.allCaughtUp')}</p>
                  <p className="text-xs text-text-muted/65 max-w-[220px] mx-auto">{t('domains.notifications.emptyBody')}</p>
                </div>
              ) : (
                <>
              {unreadMessages > 0 && (
                <button
                  onClick={() => { setIsOpen(false); navigate('/messages') }}
                  className="w-full px-4 py-4 flex items-start gap-3 text-left transition-all hover:bg-surface-2/65 bg-accent/[0.02]"
                >
                  <div className="w-9 h-9 flex items-center justify-center rounded-xl border flex-shrink-0 bg-info/10 border-info/20">
                    <MessageSquare size={16} className="text-info" aria-hidden="true" />
                  </div>
                  <div className="flex-1 min-w-0 space-y-0.5">
                    <p className="text-xs font-semibold text-text">
                      {t('domains.notifications.unreadMessagesTitle')}
                    </p>
                    <p className="text-xs text-text-secondary leading-normal">
                      {t('domains.notifications.unreadMessagesBody', { count: unreadMessages })}
                    </p>
                  </div>
                  <ChevronRight size={15} className="text-text-muted mt-1 flex-shrink-0" aria-hidden="true" />
                </button>
              )}
                {(['today', 'yesterday', 'earlier'] as const).map((groupName) => {
                  const items = grouped[groupName]
                  if (!items || items.length === 0) return null

                  return (
                    <div key={groupName} className="flex flex-col">
                      <div className="px-4 py-2 bg-surface-2/30 text-xs font-bold text-text-muted uppercase tracking-wider border-b border-border/30">
                        {groupLabel(groupName)}
                      </div>
                      <div className="divide-y divide-border/40">
                        {items.map((notif) => {
                          const meta = getNotificationMeta(notif.type)
                          const Icon = meta.icon
                          let distance: string
                          try {
                            distance = formatRelativeTime(new Date(notif.created_at))
                          } catch {
                            distance = t('domains.notifications.recently')
                          }
                          const typeLabel = t(
                            `domains.notifications.types.${notif.type}`,
                            t('domains.notifications.types.default'),
                          )

                          return (
                            <div
                              key={notif.id}
                              className="relative group/item w-full flex items-start text-left transition-all hover:bg-surface-2/65"
                            >
                              <button
                                onClick={() => handleNotificationClick(notif.id, notif.action_url)}
                                className={clsx(
                                  "flex-1 px-4 py-4 flex items-start gap-3 text-left transition-all",
                                  !notif.read ? "bg-accent/[0.02]" : "opacity-85"
                                )}
                              >
                                {/* Icon container */}
                                <div role="img" aria-label={typeLabel} title={typeLabel} className={clsx("w-9 h-9 flex items-center justify-center rounded-xl border flex-shrink-0", meta.bgColor)}>
                                  <Icon size={16} className={meta.iconColor} aria-hidden="true" />
                                </div>

                                {/* Content */}
                                <div className="flex-1 min-w-0 space-y-0.5 pr-6">
                                  <div className="flex items-start justify-between gap-2">
                                    <p className={clsx("text-xs font-semibold break-words", !notif.read ? "text-text" : "text-text-secondary")}>
                                      {notif.title}
                                    </p>
                                    {!notif.read && (
                                      <span role="img" aria-label={t('domains.notifications.unreadDot')} title={t('domains.notifications.unreadDot')}>
                                        <Circle size={6} className="fill-accent text-accent mt-2 flex-shrink-0 animate-pulse" aria-hidden="true" />
                                      </span>
                                    )}
                                  </div>
                                  <p className="text-xs text-text-secondary leading-normal line-clamp-2 break-words">
                                    {notif.body}
                                  </p>
                                  <p className="text-xs text-text-muted pt-0.5">
                                    {distance}
                                  </p>
                                </div>
                              </button>

                              {/* Dismiss button */}
                              <button
                                onClick={(e) => {
                                  e.stopPropagation()
                                  deleteNotification.mutate(notif.id)
                                }}
                                className="absolute right-2 top-2.5 p-1 min-w-9 min-h-9 flex items-center justify-center text-text-muted hover:text-danger opacity-100 sm:opacity-0 sm:group-hover/item:opacity-100 focus-visible:opacity-100 transition-opacity rounded-md hover:bg-surface-2"
                                title={t('domains.notifications.dismiss')} aria-label={t('domains.notifications.dismiss')}
                              >
                                <X size={12} />
                              </button>
                            </div>
                          )
                        })}
                      </div>
                    </div>
                  )
                })}
                </>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  )
}
