import { useState, useEffect, useRef } from 'react'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../hooks/useAuth'
import { useUserSettings } from '../../hooks/useUserSettings'
import { exportAllDataToJson, exportTableCSV, importAllDataFromJson } from '../../lib/exportUtils'
import { useAppStore } from '../../store/useAppStore'
import { ALL_NAV_OPTIONS } from '../../lib/constants'
import { useTranslation } from '../../i18n'
import { haptic } from '../../lib/haptic'
import {
  User,
  Palette,
  Bell,
  DollarSign,
  Database,
  LogOut,
  Download,
  Upload,
  AlertTriangle,
  CheckCircle,
  XCircle,
  Loader,
  Moon,
  Sun,
  X,
  Plus,
  Check,
  CalendarCheck,
  Flame,
  Wallet,
  PartyPopper,
  PiggyBank,
  BarChart3,
  Globe,
  ShieldCheck,
  Key,
  Bot,
} from 'lucide-react'
import { ACCENT_PRESETS, type AccentPreset } from '../../lib/colorUtils'
import {
  pushSupported,
  isPushSubscribed,
  subscribeToPush,
  unsubscribeFromPush,
} from '../../lib/pushNotifications'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { RecoveryKeyModal } from '../../components/auth/RecoveryKeyModal'
import { useRecoveryKeyStatus } from '../../hooks/useRecoveryKeyStatus'
import clsx from 'clsx'
import { ConnectedAgents } from './ConnectedAgents'
import { showToast } from '../../lib/toast'

// ── iOS Toggle Component ───────────────────────────────────────────────────────
const Toggle = ({
  checked,
  onChange,
  disabled,
  label,
}: {
  checked: boolean
  onChange: (v: boolean) => void
  disabled?: boolean
  label?: string
}) => {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => {
        haptic('light')
        onChange(!checked)
      }}
      className="w-11 min-h-[44px] relative inline-flex items-center flex-shrink-0 disabled:opacity-50 cursor-pointer"
    >
      <span
        aria-hidden="true"
        className={clsx(
          'w-11 h-6 rounded-full p-0.5 transition-colors inline-flex items-center',
          checked ? 'bg-success' : 'bg-surface-2 border border-border/80'
        )}
      >
        <span
          className={clsx(
            'w-5 h-5 rounded-full bg-white shadow-sm transition-transform duration-200 ease-out transform',
            checked ? 'translate-x-5' : 'translate-x-0'
          )}
        />
      </span>
    </button>
  )
}

const supabaseAny = supabase as any

const PUSH_ERROR_KEYS: Record<string, string> = {
  no_vapid_key: 'shell.settings.push_no_vapid',
  no_sw_support: 'shell.settings.push_no_support',
  permission_denied: 'shell.settings.push_denied',
  sw_failed: 'shell.settings.push_sw_failed',
  unknown: 'shell.settings.push_unknown',
}

// ── Category Editor ─────────────────────────────────────────────────────────
function CategoryEditor({
  label,
  categories,
  onChange,
}: {
  label: string
  categories: string[]
  onChange: (cats: string[]) => void
}) {
  const [input, setInput] = useState('')
  const { t } = useTranslation()
  const inputId = `category-${label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`
  const categoryLabel = (cat: string) => t(`shell.settings.categories.${cat}`, cat)
  const add = () => {
    const val = input.trim().toLowerCase()
    if (!val || categories.includes(val)) return
    haptic('light')
    onChange([...categories, val])
    setInput('')
  }
  const remove = (cat: string) => {
    haptic('light')
    onChange(categories.filter(c => c !== cat))
  }
  return (
    <div className="space-y-2.5">
      <label htmlFor={inputId} className="block text-xs font-bold text-text-muted uppercase tracking-wider">
        {label}
      </label>
      <div className="flex flex-wrap gap-1.5 min-h-[36px]">
        {categories.map(cat => (
          <span
            key={cat}
            className="inline-flex items-center gap-1.5 px-3 py-1 bg-surface-2 border border-border/80 rounded-full text-xs font-medium text-text capitalize shadow-2xs"
          >
            {categoryLabel(cat)}
            <button
              type="button"
              aria-label={t('shell.settings.remove_category', { category: categoryLabel(cat) })}
              onClick={() => remove(cat)}
              className="text-text-muted hover:text-danger active:scale-90 transition-all cursor-pointer min-w-[44px] min-h-[44px] -my-2 -mr-2 flex items-center justify-center"
            >
              <X size={12} />
            </button>
          </span>
        ))}
      </div>
      <div className="flex gap-2 pt-1">
        <input
          id={inputId}
          type="text"
          value={input}
          onChange={e => setInput(e.target.value)}
          onKeyDown={e => e.key === 'Enter' && (e.preventDefault(), add())}
          placeholder={t('shell.settings.new_category')}
          className="flex-1 bg-surface-2 border border-border/80 focus:border-accent focus:bg-surface rounded-xl px-3.5 py-2 text-xs sm:text-sm text-text placeholder-text-muted transition-all"
        />
        <button
          type="button"
          aria-label={t('shell.settings.add_category')}
          onClick={add}
          className="px-3 py-2 min-h-[44px] bg-accent/15 text-accent font-semibold rounded-xl hover:bg-accent/25 active:scale-95 transition-all cursor-pointer flex items-center gap-1 text-xs"
        >
          <Plus size={15} />
          <span>{t('common.add')}</span>
        </button>
      </div>
    </div>
  )
}

// ── Tab Types ───────────────────────────────────────────────────────────────
type Tab = 'profile' | 'appearance' | 'notifications' | 'finance' | 'data' | 'agents'

const TABS: { id: Tab; labelKey: string; icon: React.FC<any> }[] = [
  { id: 'profile', labelKey: 'shell.settings.tab_profile', icon: User },
  { id: 'appearance', labelKey: 'shell.settings.tab_appearance', icon: Palette },
  { id: 'notifications', labelKey: 'shell.settings.tab_alerts', icon: Bell },
  { id: 'finance', labelKey: 'shell.settings.tab_finance', icon: DollarSign },
  { id: 'data', labelKey: 'shell.settings.tab_data', icon: Database },
  { id: 'agents', labelKey: 'shell.settings.tab_agents', icon: Bot },
]

// ── Section Helpers ─────────────────────────────────────────────────────────
const SettingRow = ({
  icon: Icon,
  iconBg = 'bg-accent/10',
  iconColor = 'text-accent',
  label,
  sub,
  children,
  onClick,
}: {
  icon?: React.FC<any>
  iconBg?: string
  iconColor?: string
  label: string
  sub?: string
  children?: React.ReactNode
  onClick?: () => void
}) => (
  <div
    onClick={onClick}
    className={clsx(
      'flex items-center justify-between gap-3 px-3.5 py-3 transition-colors',
      onClick ? 'hover:bg-surface-2/60 active:bg-surface-2 cursor-pointer' : ''
    )}
  >
    <div className="flex items-center gap-3 min-w-0 flex-1">
      {Icon && (
        <div
          className={clsx(
            'w-8 h-8 rounded-xl flex items-center justify-center shrink-0 shadow-2xs',
            iconBg,
            iconColor
          )}
        >
          <Icon size={16} strokeWidth={2} />
        </div>
      )}
      <div className="min-w-0 flex-1">
        <p className="text-[14px] font-semibold text-text break-words">{label}</p>
        {sub && <p className="text-xs text-text-muted mt-0.5 leading-snug break-words">{sub}</p>}
      </div>
    </div>
    {children && <div className="shrink-0">{children}</div>}
  </div>
)

const SectionGroup = ({
  title,
  children,
}: {
  title?: string
  children: React.ReactNode
}) => (
  <div className="space-y-1.5">
    {title && (
      <span className="px-2 text-xs font-bold tracking-wider uppercase text-text-muted">
        {title}
      </span>
    )}
    <div className="bg-surface border border-border/80 rounded-2xl overflow-hidden divide-y divide-border/60 shadow-xs">
      {children}
    </div>
  </div>
)

// ── Main SettingsPage Component ─────────────────────────────────────────────
export function SettingsPage() {
  const { user, refreshProfile } = useAuth()
  const { data: settings, upsert, isLoading: settingsLoading } = useUserSettings()
  const {
    theme,
    setTheme,
    accentColor,
    setAccentColor,
    navItems,
    setNavItems,
    quoteIntervalHours,
    setQuoteIntervalHours,
    autoTheme,
    setAutoTheme,
  } = useAppStore()
  const { t, locale, setLocale, formatNumber, formatTime, formatPercent } = useTranslation()
  const languageChangedRef = useRef(false)
  const accountLocaleAppliedRef = useRef(false)

  const [activeTab, setActiveTab] = useState<Tab>('profile')
  const [saving, setSaving] = useState(false)
  const [saveSuccess, setSaveSuccess] = useState(false)
  const [showSignOutConfirm, setShowSignOutConfirm] = useState(false)

  // ── Profile
  const [displayName, setDisplayName] = useState('')

  // ── Finance
  const [currency, setCurrency] = useState('USD')
  const [expenseCats, setExpenseCats] = useState<string[]>([
    'food',
    'transport',
    'utilities',
    'entertainment',
    'shopping',
    'health',
    'other',
  ])
  const [incomeCats, setIncomeCats] = useState<string[]>([
    'salary',
    'freelance',
    'investment',
    'gift',
    'other',
  ])

  // ── Notifications
  const [pushEnabled, setPushEnabled] = useState(false)
  const [pushLoading, setPushLoading] = useState(false)
  const [pushError, setPushError] = useState<string | null>(null)
  const [notificationsEnabled, setNotificationsEnabled] = useState(false)
  const [morningTime, setMorningTime] = useState('08:00')
  const [nightTime, setNightTime] = useState('21:00')
  const [prefs, setPrefs] = useState<Record<string, boolean>>({
    morning_reminder: true,
    evening_reminder: true,
    task_due_today: true,
    task_overdue: true,
    streak_alert: true,
    budget_alert: true,
    goal_milestone: true,
    savings_goal_reached: true,
    weekly_review: true,
  })

  // ── Recovery Key & Password
  const { isVerified: isRecoveryVerified, refreshStatus: refreshRecoveryStatus } =
    useRecoveryKeyStatus()
  const [showRecoveryModal, setShowRecoveryModal] = useState(false)
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [updatingPassword, setUpdatingPassword] = useState(false)
  const [passwordMsg, setPasswordMsg] = useState<{
    text: string
    type: 'error' | 'success'
  } | null>(null)

  // ── Data Import/Export
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [importing, setImporting] = useState(false)
  const [importResult, setImportResult] = useState<{ ok: boolean; message: string } | null>(null)

  // ── Hydration tracking for Auto-Save
  const isHydratedRef = useRef(false)

  // Hydrate Push Support
  useEffect(() => {
    if (pushSupported) isPushSubscribed().then(setPushEnabled)
  }, [])

  // Hydrate from Settings query
  useEffect(() => {
    if (settings) {
      setCurrency(settings.currency || 'USD')
      if (settings.expense_categories?.length) setExpenseCats(settings.expense_categories)
      if (settings.income_categories?.length) setIncomeCats(settings.income_categories)
      setNotificationsEnabled(settings.notifications_enabled ?? false)
      setMorningTime(settings.morning_reminder_time?.slice(0, 5) || '08:00')
      setNightTime(settings.night_reminder_time?.slice(0, 5) || '21:00')
      if (settings.accent_color && !accentColor) setAccentColor(settings.accent_color)
      const settingsAny = settings as any
      if (!accountLocaleAppliedRef.current && !languageChangedRef.current && settingsAny.locale) {
        accountLocaleAppliedRef.current = true
        if (settingsAny.locale !== locale) setLocale(settingsAny.locale)
      }
      if (settingsAny.auto_theme && autoTheme === 'off' && settingsAny.auto_theme !== 'off') {
        setAutoTheme(settingsAny.auto_theme)
      }
      if (settingsAny.notification_preferences) {
        setPrefs(p => ({ ...p, ...settingsAny.notification_preferences }))
      }
      // Enable auto-save after initial hydration
      setTimeout(() => {
        isHydratedRef.current = true
      }, 400)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings])

  // Hydrate user profile
  useEffect(() => {
    if (user) {
      supabaseAny
        .from('user_profiles')
        .select('display_name')
        .eq('id', user.id)
        .single()
        .then(({ data }: { data: { display_name: string } | null }) => {
          if (data?.display_name) setDisplayName(data.display_name)
        })
    }
  }, [user])

  // ── Unified Save Function
  const saveSettings = async (overrides?: any) => {
    setSaving(true)
    try {
      if (user && displayName) {
        await supabaseAny
          .from('user_profiles')
          .update({ display_name: displayName })
          .eq('id', user.id)
        await refreshProfile()
      }
      await upsert.mutateAsync({
        currency,
        theme,
        accent_color: accentColor,
        expense_categories: expenseCats,
        income_categories: incomeCats,
        notifications_enabled: notificationsEnabled,
        morning_reminder_time: morningTime + ':00',
        night_reminder_time: nightTime + ':00',
        notification_preferences: prefs,
        auto_theme: autoTheme,
        locale,
        ...overrides,
      } as any)
      setSaveSuccess(true)
      setTimeout(() => setSaveSuccess(false), 2000)
    } catch (err) {
      console.error('Save settings error:', err)
    } finally {
      setSaving(false)
    }
  }

  // ── Debounced Auto-Save on Settings Change
  useEffect(() => {
    if (!isHydratedRef.current) return
    const timer = setTimeout(() => {
      saveSettings()
    }, 800)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    currency,
    expenseCats,
    incomeCats,
    notificationsEnabled,
    morningTime,
    nightTime,
    prefs,
    autoTheme,
    accentColor,
    theme,
  ])

  const handleUpdatePassword = async (e: React.FormEvent) => {
    e.preventDefault()
    haptic('light')
    if (newPassword.length < 12) {
      setPasswordMsg({ text: t('shell.settings.password_min', { count: 12 }), type: 'error' })
      return
    }
    if (newPassword !== confirmPassword) {
      setPasswordMsg({ text: t('shell.settings.passwords_mismatch'), type: 'error' })
      return
    }
    setUpdatingPassword(true)
    setPasswordMsg(null)
    try {
      const { error } = await supabase.auth.updateUser({ password: newPassword })
      if (error) {
        haptic('error')
        console.error('[Settings] password update failed:', error)
        setPasswordMsg({ text: /same password|different/i.test(error.message) ? t('shell.errors.same_password') : /at least \d+/i.test(error.message) ? t('shell.settings.password_min', { count: Number(error.message.match(/\d+/)?.[0] ?? 12) }) : t('shell.settings.password_update_failed'), type: 'error' })
      } else {
        haptic('success')
        setPasswordMsg({ text: t('shell.settings.password_updated'), type: 'success' })
        setNewPassword('')
        setConfirmPassword('')
      }
    } catch (err: any) {
      haptic('error')
      console.error('[Settings] password update failed:', err)
      setPasswordMsg({ text: t('shell.settings.password_update_failed'), type: 'error' })
    } finally {
      setUpdatingPassword(false)
    }
  }

  const handleSignOut = async () => {
    haptic('error')
    await supabase.auth.signOut()
    window.location.href = '/signin'
  }

  const handleTogglePush = async () => {
    if (!user) return
    haptic('light')
    setPushLoading(true)
    setPushError(null)
    try {
      if (pushEnabled) {
        await unsubscribeFromPush(user.id)
        setPushEnabled(false)
      } else {
        const result = await subscribeToPush(user.id)
        if (result.ok) setPushEnabled(true)
        else setPushError(t(PUSH_ERROR_KEYS[result.reason] ?? PUSH_ERROR_KEYS.unknown))
      }
    } finally {
      setPushLoading(false)
    }
  }

  const handleImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file || !user) return
    haptic('light')
    setImporting(true)
    setImportResult(null)
    try {
      const parsed = JSON.parse(await file.text())
      const knownKeys = [
        'tasks',
        'notes',
        'goals',
        'agenda_blocks',
        'daily_records',
        'inbox_items',
        'data',
      ]
      if (!knownKeys.some(k => k in parsed))
        throw new Error('invalid-backup')

      // Restore directly into Supabase
      const { totalImported } = await importAllDataFromJson(parsed, user.id)
      haptic('success')
      setImportResult({
        ok: true,
        message: t('shell.settings.imported_online', { count: totalImported }),
      })
    } catch (err) {
      haptic('error')
      setImportResult({
        ok: false,
        message: err instanceof Error && err.message === 'invalid-backup' ? t('shell.settings.import_invalid') : t('shell.settings.import_failed'),
      })
    } finally {
      setImporting(false)
      if (fileInputRef.current) fileInputRef.current.value = ''
    }
  }

  // ── Render Tabs ───────────────────────────────────────────────────────────
  const renderProfile = () => (
    <div className="space-y-4 animate-in fade-in duration-200">
      {/* Account Info Group */}
      <SectionGroup title={t('shell.settings.account_info')}>
        <SettingRow
          icon={User}
          iconBg="bg-accent/15"
          iconColor="text-accent"
          label={t('shell.settings.display_name')}
          sub={t('shell.settings.display_name_sub')}
        >
          <input
            type="text"
            value={displayName}
            onChange={e => setDisplayName(e.target.value)}
            onBlur={() => saveSettings()}
            onKeyDown={e => e.key === 'Enter' && saveSettings()}
            className="w-32 sm:w-48 bg-surface-2 border border-border/80 focus:border-accent focus:bg-surface rounded-xl px-3 py-1.5 text-xs sm:text-sm font-semibold text-text text-right transition-all"
            placeholder={t('shell.settings.your_name')}
            aria-label={t('shell.settings.display_name')}
          />
        </SettingRow>

        <SettingRow
          icon={LogOut}
          iconBg="bg-danger/10"
          iconColor="text-danger"
          label={t('more.sign_out')}
          sub={user?.email || t('shell.settings.signed_in_user')}
        >
          <button
            type="button"
            onClick={() => {
              haptic('error')
              setShowSignOutConfirm(true)
            }}
            className="px-3 py-1.5 min-h-[44px] bg-danger/10 text-danger text-xs font-semibold rounded-xl hover:bg-danger/15 active:scale-95 transition-all border border-danger/20 cursor-pointer"
          >
            {t('more.sign_out')}
          </button>
        </SettingRow>
      </SectionGroup>

      {/* Security & Recovery Group */}
      <SectionGroup title={t('shell.settings.security_recovery')}>
        <div className="p-4 sm:p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="w-8 h-8 rounded-xl bg-amber-500/10 text-amber-500 flex items-center justify-center shrink-0">
                <Key size={16} />
              </div>
              <div>
                <p className="text-sm font-semibold text-text">{t('shell.recovery.title')}</p>
                <p className="text-xs text-text-muted">{t('shell.settings.recovery_sub')}</p>
              </div>
            </div>
            <span
              className={clsx(
                'text-xs font-bold uppercase tracking-wide px-2.5 py-1 rounded-full border whitespace-nowrap shrink-0',
                isRecoveryVerified
                  ? 'bg-success/10 text-success border-success/20'
                  : 'bg-warning/10 text-warning border-warning/20 animate-pulse'
              )}
            >
              {isRecoveryVerified ? t('shell.settings.verified_check') : t('shell.profile.action_required')}
            </span>
          </div>

          <p className="text-xs text-text-secondary leading-relaxed">
            {t('shell.settings.recovery_body')}
          </p>

          <button
            type="button"
            onClick={() => {
              haptic('light')
              setShowRecoveryModal(true)
            }}
            className={clsx(
              'w-full py-2.5 px-4 rounded-xl text-xs font-semibold flex items-center justify-center gap-2 transition-all cursor-pointer shadow-xs',
              isRecoveryVerified
                ? 'bg-surface-2 hover:bg-surface-3 border border-border/80 text-text'
                : 'bg-amber-500/15 hover:bg-amber-500/25 text-amber-700 dark:text-amber-400 border border-amber-500/30 font-bold'
            )}
          >
            {isRecoveryVerified ? (
              <>
                <ShieldCheck size={14} className="text-success" />
                <span>{t('shell.settings.view_verify_recovery')}</span>
              </>
            ) : (
              <>
                <AlertTriangle size={14} className="text-warning" />
                <span>{t('shell.settings.backup_verify_recovery')}</span>
              </>
            )}
          </button>
        </div>
      </SectionGroup>

      {/* Password Update Group */}
      <SectionGroup title={t('shell.settings.change_password')}>
        <form onSubmit={handleUpdatePassword} className="p-4 sm:p-5 space-y-3">
          {passwordMsg && (
            <div
              role={passwordMsg.type === 'error' ? 'alert' : 'status'}
              className={clsx(
                'p-3 rounded-xl text-xs border flex items-center gap-2 animate-in fade-in',
                passwordMsg.type === 'error'
                  ? 'bg-danger/10 border-danger/30 text-danger'
                  : 'bg-success/10 border-success/30 text-success'
              )}
            >
              {passwordMsg.type === 'error' ? (
                <AlertTriangle size={13} />
              ) : (
                <CheckCircle size={13} />
              )}
              <span>{passwordMsg.text}</span>
            </div>
          )}

          <div>
            <label htmlFor="settings-new-password" className="block text-xs font-bold uppercase tracking-wider text-text-muted mb-1">
              {t('shell.settings.new_password')}
            </label>
            <input
              id="settings-new-password"
              type="password"
              autoComplete="new-password"
              minLength={12}
              value={newPassword}
              onChange={e => setNewPassword(e.target.value)}
              placeholder={t('shell.auth.min_chars', { count: 12 })}
              className="w-full bg-surface-2 border border-border/80 focus:border-accent focus:bg-surface rounded-xl px-3.5 py-2 text-sm text-text transition-all"
            />
          </div>

          <div>
            <label htmlFor="settings-confirm-password" className="block text-xs font-bold uppercase tracking-wider text-text-muted mb-1">
              {t('shell.settings.confirm_password')}
            </label>
            <input
              id="settings-confirm-password"
              type="password"
              autoComplete="new-password"
              minLength={12}
              value={confirmPassword}
              onChange={e => setConfirmPassword(e.target.value)}
              placeholder={t('shell.settings.reenter_password')}
              className="w-full bg-surface-2 border border-border/80 focus:border-accent focus:bg-surface rounded-xl px-3.5 py-2 text-sm text-text transition-all"
            />
          </div>

          <button
            type="submit"
            disabled={!newPassword || !confirmPassword || updatingPassword}
            aria-label={updatingPassword ? t('shell.settings.updating') : t('shell.settings.update_password')}
            className="w-full py-2.5 bg-accent text-bg font-semibold text-xs rounded-xl hover:bg-accent-dim active:scale-95 transition-all disabled:opacity-50 flex items-center justify-center gap-2 mt-2 shadow-xs cursor-pointer"
          >
            {updatingPassword && <Loader size={12} className="animate-spin" />}
            <span>{updatingPassword ? t('shell.settings.updating') : t('shell.settings.update_password')}</span>
          </button>
        </form>
      </SectionGroup>
    </div>
  )

  const renderAppearance = () => {
    const THEME_PRESETS: {
      id: import('../../store/useAppStore').Theme
      labelKey: string
      descriptionKey: string
      swatches: [string, string, string]
    }[] = [
      {
        id: 'dark',
        labelKey: 'shell.settings.themes.midnight.label',
        descriptionKey: 'shell.settings.themes.midnight.description',
        swatches: ['#0a0a0a', '#c8b89a', '#f0ede8'],
      },
      {
        id: 'light',
        labelKey: 'shell.settings.themes.daylight.label',
        descriptionKey: 'shell.settings.themes.daylight.description',
        swatches: ['#fcfbfa', '#b09a75', '#1a1918'],
      },
      {
        id: 'oled',
        labelKey: 'shell.settings.themes.oled.label',
        descriptionKey: 'shell.settings.themes.oled.description',
        swatches: ['#000000', '#c8b89a', '#ffffff'],
      },
      {
        id: 'warm-paper',
        labelKey: 'shell.settings.themes.warm-paper.label',
        descriptionKey: 'shell.settings.themes.warm-paper.description',
        swatches: ['#F7F4EE', '#6B5344', '#1e1a15'],
      },
      {
        id: 'nordic-dusk',
        labelKey: 'shell.settings.themes.nordic-dusk.label',
        descriptionKey: 'shell.settings.themes.nordic-dusk.description',
        swatches: ['#0f172a', '#94c5f8', '#e8f0fe'],
      },
    ]

    return (
      <div className="space-y-4 animate-in fade-in duration-200">
        {/* Theme Presets */}
        <SectionGroup title={t('shell.settings.theme_palette')}>
          <div className="p-4 sm:p-5">
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
              {THEME_PRESETS.map(preset => {
                const selected = theme === preset.id
                return (
                  <button
                    key={preset.id}
                    type="button"
                    aria-pressed={selected}
                    aria-label={t(preset.labelKey)}
                    onClick={() => {
                      haptic('light')
                      setTheme(preset.id)
                    }}
                    className={clsx(
                      'flex flex-col items-center gap-2 py-3 px-2 rounded-2xl border transition-all relative cursor-pointer',
                      selected
                        ? 'border-accent bg-accent/8 shadow-xs ring-1 ring-accent'
                        : 'border-border/80 hover:border-border hover:bg-surface-2'
                    )}
                  >
                    <div
                      className="w-12 h-8 rounded-lg border border-border/70 overflow-hidden flex shadow-2xs"
                      style={{ backgroundColor: preset.swatches[0] }}
                    >
                      <div className="w-1/3 h-full" style={{ backgroundColor: preset.swatches[1] }} />
                      <div className="flex-1 h-full flex flex-col justify-center items-center gap-1 px-1">
                        <div
                          className="w-full h-1 rounded-full opacity-70"
                          style={{ backgroundColor: preset.swatches[2] }}
                        />
                        <div
                          className="w-3/4 h-0.5 rounded-full opacity-40"
                          style={{ backgroundColor: preset.swatches[2] }}
                        />
                      </div>
                    </div>
                    <div className="text-center leading-tight">
                      <p
                        className={clsx(
                          'text-xs font-semibold',
                          selected ? 'text-accent' : 'text-text'
                        )}
                      >
                        {t(preset.labelKey)}
                      </p>
                      <p className="text-xs text-text-muted mt-0.5 break-words">{t(preset.descriptionKey)}</p>
                    </div>
                    {selected && (
                      <div className="absolute top-1.5 right-1.5 w-4 h-4 bg-accent rounded-full flex items-center justify-center shadow-xs">
                        <Check size={10} className="text-bg" strokeWidth={3} />
                      </div>
                    )}
                  </button>
                )
              })}
            </div>
          </div>
        </SectionGroup>

        {/* Theme Mode */}
        <SectionGroup title={t('shell.settings.theme_automation')}>
          {([
            { value: 'off', label: t('shell.settings.auto_off_label'), sub: t('shell.settings.auto_off_sub') },
            {
              value: 'time',
              label: t('shell.settings.auto_time_label'),
              sub: t('shell.settings.auto_time_sub', {
                start: formatTime(new Date(2024, 0, 1, 6, 0)),
                end: formatTime(new Date(2024, 0, 1, 19, 0)),
              }),
            },
            {
              value: 'system',
              label: t('shell.settings.auto_system_label'),
              sub: t('shell.settings.auto_system_sub'),
            },
          ] as const).map(opt => {
            const isSelected = autoTheme === opt.value
            return (
              <button
                type="button"
                key={opt.value}
                role="radio"
                aria-checked={isSelected}
                onClick={() => {
                  haptic('light')
                  setAutoTheme(opt.value)
                }}
                className="w-full flex items-center justify-between gap-4 px-4 py-3.5 min-h-[44px] text-left hover:bg-surface-2/60 active:bg-surface-2 transition-colors cursor-pointer"
              >
                <div>
                  <p className="text-sm font-semibold text-text">{opt.label}</p>
                  <p className="text-xs text-text-muted mt-0.5">{opt.sub}</p>
                </div>
                <div
                  className={clsx(
                    'w-5 h-5 rounded-full border-2 flex items-center justify-center transition-all',
                    isSelected ? 'border-accent bg-accent' : 'border-border'
                  )}
                >
                  {isSelected && <Check size={11} className="text-bg" strokeWidth={3} />}
                </div>
              </button>
            )
          })}
        </SectionGroup>

        {/* Accent Color */}
        <SectionGroup title={t('shell.settings.accent_color')}>
          <div className="p-4 sm:p-5 space-y-4">
            <p className="text-xs text-text-muted leading-relaxed">
              {t('shell.settings.accent_body')}
            </p>
            <div className="grid grid-cols-4 gap-2.5">
              {ACCENT_PRESETS.map((preset: AccentPreset) => {
                const selected = (accentColor ?? ACCENT_PRESETS[0].value) === preset.value
                return (
                  <button
                    key={preset.value}
                    type="button"
                    onClick={() => {
                      haptic('light')
                      setAccentColor(preset.value)
                    }}
                    title={t(`shell.settings.accents.${preset.name.toLowerCase()}`, preset.name)}
                    aria-label={t(`shell.settings.accents.${preset.name.toLowerCase()}`, preset.name)}
                    aria-pressed={selected}
                    className={clsx(
                      'flex flex-col items-center gap-2 py-2.5 rounded-xl border transition-all cursor-pointer',
                      selected
                        ? 'border-accent bg-surface-2 shadow-xs'
                        : 'border-border/80 hover:border-border hover:bg-surface-2/60'
                    )}
                  >
                    <span
                      className="w-7 h-7 rounded-full border border-border/70 flex items-center justify-center shadow-xs"
                      style={{ backgroundColor: preset.value }}
                    >
                      {selected && <Check size={13} className="text-bg" strokeWidth={3} />}
                    </span>
                    <span className="text-xs font-medium text-text-muted break-words text-center">{t(`shell.settings.accents.${preset.name.toLowerCase()}`, preset.name)}</span>
                  </button>
                )
              })}
            </div>

            <div className="flex items-center gap-3 pt-3 border-t border-border/60">
              <label htmlFor="settings-custom-accent-color" className="relative w-11 h-11 rounded-full border border-border overflow-hidden shrink-0 cursor-pointer shadow-xs">
                <input
                  id="settings-custom-accent-color"
                  type="color"
                  aria-label={t('shell.settings.custom_swatch')}
                  value={accentColor ?? ACCENT_PRESETS[0].value}
                  onChange={e => {
                    haptic('light')
                    setAccentColor(e.target.value)
                  }}
                  className="absolute inset-0 w-full h-full cursor-pointer opacity-0"
                />
                <span
                  className="absolute inset-0"
                  style={{ backgroundColor: accentColor ?? ACCENT_PRESETS[0].value }}
                />
              </label>
              <div className="min-w-0 flex-1">
                <p className="text-xs font-semibold text-text">{t('shell.settings.custom_swatch')}</p>
                <p className="text-xs text-text-muted">{t('shell.settings.custom_swatch_sub')}</p>
              </div>
              {accentColor && (
                <button
                  type="button"
                  onClick={() => {
                    haptic('light')
                    setAccentColor(null)
                  }}
                  className="text-xs font-semibold text-text-muted hover:text-danger transition-colors cursor-pointer min-h-[44px] px-2 -m-2"
                >
                  {t('shell.settings.reset_default')}
                </button>
              )}
            </div>
          </div>
        </SectionGroup>

        {/* Navigation & Quotes */}
        <SectionGroup title={t('shell.settings.workspace_layout')}>
          <div className="p-4 sm:p-5 space-y-4">
            <div>
              <p className="text-xs font-bold text-text mb-1">{t('shell.settings.bottom_shortcuts')}</p>
              <p className="text-xs text-text-muted mb-3">
                {t('shell.settings.bottom_shortcuts_sub')}
              </p>
              <div className="grid grid-cols-2 gap-2">
                {ALL_NAV_OPTIONS.filter(o => o.key !== 'search').map(opt => {
                  const Icon = opt.icon
                  const selected = navItems.includes(opt.key)
                  return (
                    <button
                      key={opt.key}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => {
                        haptic('light')
                        if (selected) {
                          if (navItems.length <= 1) return
                          setNavItems(navItems.filter(k => k !== opt.key))
                        } else {
                          setNavItems(
                            navItems.length >= 4
                              ? [...navItems.slice(0, 3), opt.key]
                              : [...navItems, opt.key]
                          )
                        }
                      }}
                      className={clsx(
                        'flex items-center gap-2.5 px-3 py-2.5 rounded-xl border text-xs font-semibold transition-all cursor-pointer',
                        selected
                          ? 'bg-accent/10 border-accent text-accent'
                          : 'bg-surface-2 border-border/80 text-text-muted hover:text-text'
                      )}
                    >
                      <Icon size={14} />
                      <span className="break-words text-left">{t(opt.labelKey, opt.label)}</span>
                      {selected && (
                        <span className="ml-auto w-4 h-4 bg-accent rounded-full flex items-center justify-center shrink-0">
                          <span className="text-xs text-bg font-bold">
                            {formatNumber(navItems.indexOf(opt.key) + 2)}
                          </span>
                        </span>
                      )}
                    </button>
                  )
                })}
              </div>
            </div>

            <div className="pt-3 border-t border-border/60">
              <p className="text-xs font-bold text-text mb-1">{t('shell.settings.quote_rotation')}</p>
              <p className="text-xs text-text-muted mb-2">{t('shell.settings.quote_rotation_sub')}</p>
              <div className="grid grid-cols-4 gap-2">
                {[1, 6, 12, 24].map(h => (
                  <button
                    key={h}
                    type="button"
                    aria-pressed={quoteIntervalHours === h}
                    onClick={() => {
                      haptic('light')
                      setQuoteIntervalHours(h)
                    }}
                    className={clsx(
                      'py-2 rounded-xl border text-xs font-semibold transition-all cursor-pointer',
                      quoteIntervalHours === h
                        ? 'bg-accent text-bg border-accent shadow-xs'
                        : 'bg-surface-2 border-border/80 text-text-muted hover:text-text'
                    )}
                  >
                    {t('shell.settings.quote_hours', { count: h })}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </SectionGroup>

        {/* Language */}
        <SectionGroup title={t('settings.language', 'Language')}>
          <div className="p-4 sm:p-5">
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                lang="en"
                aria-pressed={locale === 'en'}
                onClick={() => {
                  haptic('light')
                  languageChangedRef.current = true
                  setLocale('en')
                  if (!settingsLoading) void saveSettings({ locale: 'en' })
                }}
                className={clsx(
                  'flex items-center justify-center gap-2 py-2.5 rounded-xl border text-xs font-semibold transition-all cursor-pointer',
                  locale === 'en'
                    ? 'bg-accent text-bg border-accent shadow-xs'
                    : 'bg-surface-2 border-border/80 text-text-muted hover:text-text'
                )}
              >
                English
              </button>
              <button
                type="button"
                lang="fr"
                aria-pressed={locale === 'fr'}
                onClick={() => {
                  haptic('light')
                  languageChangedRef.current = true
                  setLocale('fr')
                  if (!settingsLoading) void saveSettings({ locale: 'fr' })
                }}
                className={clsx(
                  'flex items-center justify-center gap-2 py-2.5 rounded-xl border text-xs font-semibold transition-all cursor-pointer',
                  locale === 'fr'
                    ? 'bg-accent text-bg border-accent shadow-xs'
                    : 'bg-surface-2 border-border/80 text-text-muted hover:text-text'
                )}
              >
                Français
              </button>
            </div>
            <p className="text-xs text-text-muted mt-3">{t('shell.settings.language_saved')}</p>
          </div>
        </SectionGroup>
      </div>
    )
  }

  const renderNotifications = () => (
    <div className="space-y-4 animate-in fade-in duration-200">
      {/* Master Toggle */}
      <SectionGroup title={t('shell.settings.master_alerts')}>
        <SettingRow
          icon={Bell}
          iconBg="bg-rose-500/10"
          iconColor="text-rose-500"
          label={t('shell.settings.enable_push')}
          sub={t('shell.settings.enable_push_sub')}
        >
          <Toggle checked={notificationsEnabled} onChange={setNotificationsEnabled} label={t('shell.settings.enable_push')} />
        </SettingRow>

        {pushSupported && (
          <SettingRow
            icon={Globe}
            iconBg="bg-blue-500/10"
            iconColor="text-blue-500"
            label={t('shell.settings.browser_push')}
            sub={pushEnabled ? t('shell.settings.device_registered') : t('shell.settings.push_register')}
          >
            <button
              type="button"
              onClick={handleTogglePush}
              disabled={pushLoading}
              aria-label={pushEnabled ? t('shell.settings.unregister') : t('shell.settings.register')}
              className={clsx(
                'flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-xl transition-all disabled:opacity-50 border cursor-pointer',
                pushEnabled
                  ? 'text-danger bg-danger/10 border-danger/25 hover:bg-danger/15'
                  : 'text-accent bg-accent/10 border-accent/25 hover:bg-accent/15'
              )}
            >
              {pushLoading && <Loader size={12} className="animate-spin" />}
              <span>{pushEnabled ? t('shell.settings.unregister') : t('shell.settings.register')}</span>
            </button>
          </SettingRow>
        )}
      </SectionGroup>

      {pushError && (
        <div role="alert" className="flex items-start gap-2.5 p-3.5 bg-warning/10 border border-warning/25 rounded-2xl text-xs text-warning">
          <AlertTriangle size={15} className="shrink-0 mt-0.5" />
          <span className="leading-relaxed">{pushError}</span>
        </div>
      )}

      {/* Schedule Times */}
      {notificationsEnabled && (
        <>
          <SectionGroup title={t('shell.settings.reminder_times')}>
            <div className="p-4 sm:p-5">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="settings-morning-time" className="flex items-center gap-1.5 text-xs text-text-muted uppercase tracking-wider mb-1.5 font-bold">
                    <Sun size={12} className="text-amber-500" aria-hidden="true" /> {t('shell.settings.morning_ritual')}
                  </label>
                  <input
                    id="settings-morning-time"
                    type="time"
                    value={morningTime}
                    onChange={e => setMorningTime(e.target.value)}
                    className="w-full bg-surface-2 border border-border/80 focus:border-accent focus:bg-surface rounded-xl px-3 py-2 text-sm font-semibold text-text transition-all"
                  />
                </div>
                <div>
                  <label htmlFor="settings-night-time" className="flex items-center gap-1.5 text-xs text-text-muted uppercase tracking-wider mb-1.5 font-bold">
                    <Moon size={12} className="text-indigo-400" aria-hidden="true" /> {t('shell.settings.evening_review')}
                  </label>
                  <input
                    id="settings-night-time"
                    type="time"
                    value={nightTime}
                    onChange={e => setNightTime(e.target.value)}
                    className="w-full bg-surface-2 border border-border/80 focus:border-accent focus:bg-surface rounded-xl px-3 py-2 text-sm font-semibold text-text transition-all"
                  />
                </div>
              </div>
            </div>
          </SectionGroup>

          {/* Preferences Grid */}
          <SectionGroup title={t('shell.settings.alert_channels')}>
            {[
              {
                key: 'morning_reminder',
                icon: Sun,
                label: t('shell.settings.notif.morning_reminder.label'),
                sub: t('shell.settings.notif.morning_reminder.sub'),
                color: 'text-amber-500',
                bg: 'bg-amber-500/10',
              },
              {
                key: 'evening_reminder',
                icon: Moon,
                label: t('shell.settings.notif.evening_reminder.label'),
                sub: t('shell.settings.notif.evening_reminder.sub'),
                color: 'text-indigo-400',
                bg: 'bg-indigo-500/10',
              },
              {
                key: 'task_due_today',
                icon: CalendarCheck,
                label: t('shell.settings.notif.task_due_today.label'),
                sub: t('shell.settings.notif.task_due_today.sub', { time: formatTime(new Date(2024, 0, 1, 7, 0)) }),
                color: 'text-blue-500',
                bg: 'bg-blue-500/10',
              },
              {
                key: 'task_overdue',
                icon: AlertTriangle,
                label: t('shell.settings.notif.task_overdue.label'),
                sub: t('shell.settings.notif.task_overdue.sub'),
                color: 'text-rose-500',
                bg: 'bg-rose-500/10',
              },
              {
                key: 'streak_alert',
                icon: Flame,
                label: t('shell.settings.notif.streak_alert.label'),
                sub: t('shell.settings.notif.streak_alert.sub'),
                color: 'text-amber-500',
                bg: 'bg-amber-500/10',
              },
              {
                key: 'budget_alert',
                icon: Wallet,
                label: t('shell.settings.notif.budget_alert.label'),
                sub: t('shell.settings.notif.budget_alert.sub', { percent: formatPercent(0.8) }),
                color: 'text-emerald-500',
                bg: 'bg-emerald-500/10',
              },
              {
                key: 'goal_milestone',
                icon: PartyPopper,
                label: t('shell.settings.notif.goal_milestone.label'),
                sub: t('shell.settings.notif.goal_milestone.sub'),
                color: 'text-purple-500',
                bg: 'bg-purple-500/10',
              },
              {
                key: 'savings_goal_reached',
                icon: PiggyBank,
                label: t('shell.settings.notif.savings_goal_reached.label'),
                sub: t('shell.settings.notif.savings_goal_reached.sub'),
                color: 'text-emerald-500',
                bg: 'bg-emerald-500/10',
              },
              {
                key: 'weekly_review',
                icon: BarChart3,
                label: t('shell.settings.notif.weekly_review.label'),
                sub: t('shell.settings.notif.weekly_review.sub', { time: formatTime(new Date(2024, 0, 1, 19, 0)) }),
                color: 'text-cyan-500',
                bg: 'bg-cyan-500/10',
              },
            ].map(item => (
              <div
                key={item.key}
                className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-surface-2/40 transition-colors"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className={clsx(
                      'w-7 h-7 rounded-lg flex items-center justify-center shrink-0 shadow-2xs',
                      item.bg,
                      item.color
                    )}
                  >
                    <item.icon size={15} />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs sm:text-sm font-semibold text-text break-words">
                      {item.label}
                    </p>
                    <p className="text-xs text-text-muted mt-0.5 break-words">{item.sub}</p>
                  </div>
                </div>
                <Toggle
                  label={item.label}
                  checked={prefs[item.key] !== false}
                  onChange={v => setPrefs({ ...prefs, [item.key]: v })}
                />
              </div>
            ))}
          </SectionGroup>
        </>
      )}
    </div>
  )

  const renderFinance = () => (
    <div className="space-y-4 animate-in fade-in duration-200">
      {/* Currency Selection */}
      <SectionGroup title={t('shell.settings.display_currency')}>
        <SettingRow
          icon={DollarSign}
          iconBg="bg-emerald-500/10"
          iconColor="text-emerald-500"
          label={t('shell.settings.default_currency')}
          sub={t('shell.settings.default_currency_sub')}
        >
          <select
            aria-label={t('shell.settings.default_currency')}
            value={currency}
            onChange={e => {
              haptic('light')
              setCurrency(e.target.value)
            }}
            className="bg-surface-2 border border-border/80 focus:border-accent focus:bg-surface rounded-xl px-3 py-1.5 text-xs sm:text-sm font-semibold text-text transition-all cursor-pointer"
          >
            {['USD', 'EUR', 'GBP', 'XOF', 'NGN', 'GHS', 'JPY', 'INR', 'CAD', 'AUD'].map(c => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </SettingRow>
      </SectionGroup>

      {/* Categories */}
      <SectionGroup title={t('shell.settings.categories_title')}>
        <div className="p-4 sm:p-5 space-y-5">
          <CategoryEditor
            label={t('shell.settings.expense_categories')}
            categories={expenseCats}
            onChange={setExpenseCats}
          />
          <div className="border-t border-border/60 pt-5">
            <CategoryEditor
              label={t('shell.settings.income_categories')}
              categories={incomeCats}
              onChange={setIncomeCats}
            />
          </div>
        </div>
      </SectionGroup>
    </div>
  )

  const renderData = () => (
    <div className="space-y-4 animate-in fade-in duration-200">
      {/* Export Group */}
      <SectionGroup title={t('shell.settings.data_export')}>
        <div className="p-4 sm:p-5 space-y-3">
          <p className="text-xs text-text-muted leading-relaxed">
            {t('shell.settings.data_export_body')}
          </p>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => {
                haptic('light')
                if (user) void exportAllDataToJson(user.id)
              }}
              className="col-span-2 flex items-center justify-center gap-2 py-3 bg-accent text-bg font-semibold rounded-xl text-xs hover:bg-accent-dim active:scale-95 transition-all shadow-xs cursor-pointer"
            >
              <Download size={14} />
              <span>{t('shell.settings.full_backup')}</span>
            </button>

            {([
              { table: 'tasks', labelKey: 'nav.tasks' },
              { table: 'notes', labelKey: 'nav.notes' },
              { table: 'books', labelKey: 'nav.books' },
              { table: 'goals', labelKey: 'nav.goals' },
              { table: 'agenda_blocks', labelKey: 'nav.agenda' },
              { table: 'inbox_items', labelKey: 'nav.inbox' },
              { table: 'transactions', labelKey: 'nav.finance' },
            ] as const).map(({ table, labelKey }) => (
              <button
                key={table}
                type="button"
                onClick={async () => {
                  haptic('light')
                  if (!user || !(await exportTableCSV(user.id, table, t(labelKey)))) {
                    showToast(t('common.nothing_to_export'))
                  }
                }}
                className="flex items-center justify-center gap-1.5 py-2.5 bg-surface-2 text-text text-xs font-semibold rounded-xl hover:bg-surface-3 border border-border/80 active:scale-95 transition-all cursor-pointer"
              >
                <Download size={12} className="text-text-muted" />
                <span>{t('shell.settings.csv_label', { label: t(labelKey) })}</span>
              </button>
            ))}
          </div>
        </div>
      </SectionGroup>

      {/* Import Group */}
      <SectionGroup title={t('shell.settings.restore_backup')}>
        <div className="p-4 sm:p-5 space-y-3">
          <p className="text-xs text-text-muted leading-relaxed">
            {t('shell.settings.restore_body')}
          </p>
          <input
            ref={fileInputRef}
            type="file"
            aria-label={t('shell.settings.import_backup')}
            tabIndex={-1}
            accept=".json,application/json"
            onChange={handleImport}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => {
              haptic('light')
              fileInputRef.current?.click()
            }}
            disabled={importing}
            className="w-full py-3 bg-surface-2 text-text font-semibold text-xs rounded-xl hover:bg-surface-3 border border-border/80 active:scale-95 transition-all flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer shadow-xs"
          >
            {importing ? (
              <>
                <Loader size={14} className="animate-spin" />
                <span>{t('shell.settings.importing')}</span>
              </>
            ) : (
              <>
                <Upload size={14} />
                <span>{t('shell.settings.import_backup')}</span>
              </>
            )}
          </button>

          {importResult && (
            <div
              role={importResult.ok ? 'status' : 'alert'}
              className={clsx(
                'flex items-start gap-2.5 p-3.5 rounded-xl text-xs font-medium border',
                importResult.ok
                  ? 'bg-success/10 border-success/20 text-success'
                  : 'bg-danger/10 border-danger/20 text-danger'
              )}
            >
              {importResult.ok ? (
                <CheckCircle size={15} className="shrink-0 mt-0.5" />
              ) : (
                <XCircle size={15} className="shrink-0 mt-0.5" />
              )}
              <span className="leading-relaxed">{importResult.message}</span>
            </div>
          )}

          {importResult?.ok && (
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="w-full py-2.5 mt-2 bg-accent text-bg font-semibold text-xs rounded-xl hover:bg-accent-dim active:scale-95 transition-all cursor-pointer"
            >
              {t('shell.settings.reload_imported')}
            </button>
          )}
        </div>
      </SectionGroup>

    </div>
  )

  return (
    <div className="max-w-xl mx-auto space-y-4 pb-20">
      {/* Header */}
      <header className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl leading-tight font-display font-bold text-text tracking-tight">
            {t('settings.title')}
          </h1>
          <p className="text-xs sm:text-sm text-text-muted mt-0.5">{t('shell.settings.subtitle')}</p>
        </div>

        {/* Auto-Save Toast Status */}
        <div className="flex items-center gap-2">
          {saving && (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 bg-surface-2 text-text-muted rounded-full text-xs border border-border/70 shadow-2xs">
              <Loader size={12} className="animate-spin text-accent" />
              <span>{t('shell.settings.saving')}</span>
            </span>
          )}
          {saveSuccess && !saving && (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 bg-success/15 text-success rounded-full text-xs font-bold border border-success/25 animate-in fade-in shadow-2xs">
              <Check size={12} strokeWidth={2.5} />
              <span>{t('common.saved')}</span>
            </span>
          )}
        </div>
      </header>

      {/* Unverified Recovery Key Alert Banner */}
      {!isRecoveryVerified && (
        <div className="bg-warning/10 border border-warning/30 rounded-[20px] p-4 flex flex-col items-stretch gap-3 animate-in fade-in sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-warning/20 flex items-center justify-center text-warning shrink-0">
              <Key size={16} />
            </div>
            <div>
              <p className="text-xs font-bold text-text">{t('shell.settings.recovery_banner_title')}</p>
              <p className="text-xs text-text-muted">
                {t('shell.settings.recovery_banner_body')}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              haptic('light')
              setShowRecoveryModal(true)
            }}
            className="h-10 px-4 bg-warning text-bg font-bold text-[13px] rounded-full hover:bg-warning/90 active:scale-95 transition-all whitespace-nowrap cursor-pointer shadow-xs sm:shrink-0"
          >
            {t('shell.settings.backup_now')}
          </button>
        </div>
      )}

      {/* iOS Segmented Tab Switcher (Matches BooksPage) */}
      <div role="tablist" aria-label={t('shell.settings.tabs_label')} className="grid grid-cols-3 sm:grid-cols-6 gap-1 p-1 bg-surface-2 border border-border/80 rounded-[18px]">
        {TABS.map(tab => {
          const Icon = tab.icon
          const isActive = activeTab === tab.id
          const showDot = tab.id === 'profile' && !isRecoveryVerified
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              aria-label={t(tab.labelKey)}
              onClick={() => {
                haptic('light')
                setActiveTab(tab.id)
              }}
              className={clsx(
                'relative flex min-w-0 items-center justify-center gap-1 h-10 px-1 rounded-[14px] transition-all duration-200 font-semibold cursor-pointer',
                isActive
                  ? 'bg-surface text-text shadow-xs'
                  : 'text-text-muted hover:text-text-secondary'
              )}
            >
              <Icon size={15} strokeWidth={isActive ? 2.5 : 1.75} />
              <span className="text-xs sm:text-[13px] whitespace-nowrap truncate">
                {t(tab.labelKey)}
              </span>
              {showDot && (
                <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-warning ring-2 ring-surface animate-pulse" />
              )}
            </button>
          )
        })}
      </div>

      {/* Active Tab Content */}
      <main>
        {activeTab === 'profile' && renderProfile()}
        {activeTab === 'appearance' && renderAppearance()}
        {activeTab === 'notifications' && renderNotifications()}
        {activeTab === 'finance' && renderFinance()}
        {activeTab === 'data' && renderData()}
        {activeTab === 'agents' && <ConnectedAgents />}
      </main>

      <ConfirmDialog
        open={showSignOutConfirm}
        onOpenChange={setShowSignOutConfirm}
        title={t('shell.more.sign_out_title')}
        description={t('shell.settings.sign_out_body')}
        confirmLabel={t('more.sign_out')}
        variant="danger"
        onConfirm={handleSignOut}
      />

      {user && (
        <RecoveryKeyModal
          userId={user.id}
          email={user.email || ''}
          open={showRecoveryModal}
          onOpenChange={setShowRecoveryModal}
          onVerified={refreshRecoveryStatus}
        />
      )}
    </div>
  )
}
