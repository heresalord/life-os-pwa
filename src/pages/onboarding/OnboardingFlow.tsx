import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../../hooks/useAuth'
import { useAppStore } from '../../store/useAppStore'
import { userSettingsApi } from '../../api/userSettings'
import { userProfilesApi } from '../../api/userProfiles'
import { useTranslation } from '../../i18n'
// eslint-disable-next-line @typescript-eslint/no-explicit-any
import { supabase as supa } from '../../lib/supabase'
const sbAny = supa as any

export function OnboardingFlow() {
  const { user, profile, refreshProfile } = useAuth()
  const navigate = useNavigate()
  const { setTimezone: setStoreTimezone, setTheme } = useAppStore()
  const { t, locale, setLocale, formatNumber } = useTranslation()

  const [step, setStep] = useState(1)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const [name, setName] = useState('')
  const [timezone, setTimezone] = useState(Intl.DateTimeFormat().resolvedOptions().timeZone)
  const [currency, setCurrency] = useState('USD')
  const [morningTime, setMorningTime] = useState('07:00')
  const [nightTime, setNightTime] = useState('21:00')

  useEffect(() => {
    if (profile?.display_name && !name) setName(profile.display_name)
  }, [profile]) // eslint-disable-line react-hooks/exhaustive-deps

  const handleComplete = async () => {
    if (!user) return
    setLoading(true)
    setError('')
    try {
      // 1. Create/upsert user_settings
      await userSettingsApi.upsert({
        user_id: user.id,
        currency,
        morning_reminder_time: morningTime,
        night_reminder_time: nightTime,
        notifications_enabled: false,
        theme: 'light',
        locale,
      })

      // 2. Update profile — if the trigger hasn't created it yet, insert it
      try {
        await userProfilesApi.update(user.id, {
          display_name: name.trim(),
          timezone,
          onboarded: true,
        })
      } catch {
        // Profile row may not exist yet if trigger was slow — insert it
        await sbAny.from('user_profiles').upsert({
          id: user.id,
          display_name: name.trim(),
          timezone,
          onboarded: true,
        }, { onConflict: 'id' })
      }

      // 3. Apply timezone + theme locally
      setStoreTimezone(timezone)
      setTheme('light')

      // 4. Refresh profile in auth state from Supabase
      await refreshProfile()

      navigate('/', { replace: true })
    } catch (err) {
      console.error('Onboarding error:', err)
      setError(t('shell.onboarding.error'))
    } finally {
      setLoading(false)
    }
  }

  const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) &&
    !(window as unknown as Record<string, unknown>).MSStream

  return (
    <div className="min-h-screen bg-bg flex flex-col items-center justify-center p-4">
      <div className="w-full max-w-md bg-surface border border-border rounded-2xl shadow-lg p-6 sm:p-8">
        <div className="mb-8">
          <div className="flex items-center justify-between mb-4">
            <h1 className="text-2xl font-display text-accent">Kairo</h1>
            <span className="text-text-muted text-sm">{t('shell.onboarding.step', { step: formatNumber(step), total: formatNumber(5) })}</span>
          </div>
          <div className="w-full bg-surface-2 rounded-full h-1.5 overflow-hidden" role="progressbar" aria-label={t('shell.onboarding.progress')} aria-valuemin={1} aria-valuemax={5} aria-valuenow={step}>
            <div className="bg-accent h-full rounded-full transition-all duration-300" style={{ width: `${(step / 5) * 100}%` }} />
          </div>
        </div>

        <div role="group" aria-label={t('shell.auth.language')} className="flex items-center gap-1 mb-6 rounded-xl bg-surface-2 border border-border p-1 w-fit">
          {(['en', 'fr'] as const).map(code => (
            <button
              key={code}
              type="button"
              lang={code}
              aria-pressed={locale === code}
              onClick={() => setLocale(code)}
              className={`min-h-[44px] px-3 rounded-lg text-xs font-semibold transition-colors ${locale === code ? 'bg-accent text-bg' : 'text-text-secondary hover:text-text'}`}
            >
              {code === 'en' ? 'English' : 'Français'}
            </button>
          ))}
        </div>

        {error && (
          <div role="alert" className="mb-4 p-3 bg-danger/10 border border-danger/30 rounded-xl text-sm text-danger">
            {error}
          </div>
        )}

        {step === 1 && (
          <div className="space-y-6">
            <div>
              <h2 className="text-lg text-text font-medium mb-1">{t('shell.onboarding.name_title')}</h2>
              <p className="text-text-secondary text-sm mb-4">{t('shell.onboarding.name_subtitle')}</p>
              <input id="onboarding-name" type="text" autoComplete="name" value={name} onChange={e => setName(e.target.value)}
                placeholder={t('shell.onboarding.name_placeholder')} autoFocus aria-label={t('shell.onboarding.name_title')}
                className="selectable w-full bg-surface-2 border border-border rounded-xl px-4 py-3 text-text focus:border-accent" />
            </div>
            <button onClick={() => name.trim() && setStep(2)} disabled={!name.trim()}
              className="w-full bg-accent text-bg font-medium rounded-xl py-3 min-h-[44px] hover:bg-accent-dim transition-colors disabled:opacity-50">
              {t('shell.onboarding.continue')}
            </button>
          </div>
        )}

        {step === 2 && (
          <div className="space-y-6">
            <div>
              <h2 className="text-lg text-text font-medium mb-1">{t('shell.onboarding.timezone_title')}</h2>
              <p className="text-text-secondary text-sm mb-4">{t('shell.onboarding.timezone_subtitle')}</p>
              <input id="onboarding-timezone" type="text" aria-label={t('shell.onboarding.timezone_title')} value={timezone} onChange={e => setTimezone(e.target.value)}
                className="selectable w-full bg-surface-2 border border-border rounded-xl px-4 py-3 text-text focus:border-accent" />
              <p className="text-text-muted text-xs mt-2">{t('shell.onboarding.timezone_hint')}</p>
            </div>
            <div className="flex gap-3">
              <button onClick={() => setStep(1)} className="flex-1 bg-surface-2 text-text font-medium rounded-xl py-3 min-h-[44px] hover:bg-muted transition-colors">{t('common.back')}</button>
              <button onClick={() => timezone.trim() && setStep(3)} disabled={!timezone.trim()}
                className="flex-[2] bg-accent text-bg font-medium rounded-xl py-3 min-h-[44px] hover:bg-accent-dim transition-colors disabled:opacity-50">{t('shell.onboarding.continue')}</button>
            </div>
          </div>
        )}

        {step === 3 && (
          <div className="space-y-6">
            <div>
              <h2 className="text-lg text-text font-medium mb-1">{t('shell.onboarding.currency_title')}</h2>
              <p className="text-text-secondary text-sm mb-4">{t('shell.onboarding.currency_subtitle')}</p>
              <div>
                <label htmlFor="onboarding-currency" className="block text-xs text-text-muted mb-1 uppercase tracking-wider">{t('shell.onboarding.currency_label')}</label>
                <input id="onboarding-currency" type="text" value={currency} onChange={e => setCurrency(e.target.value.toUpperCase())} maxLength={3}
                  className="selectable w-full bg-surface-2 border border-border rounded-xl px-4 py-3 text-text focus:border-accent text-center uppercase font-medium" />
              </div>
            </div>
            <div className="flex gap-3">
              <button onClick={() => setStep(2)} className="flex-1 bg-surface-2 text-text font-medium rounded-xl py-3 min-h-[44px] hover:bg-muted transition-colors">{t('common.back')}</button>
              <button onClick={() => currency && setStep(4)} disabled={!currency}
                className="flex-[2] bg-accent text-bg font-medium rounded-xl py-3 min-h-[44px] hover:bg-accent-dim transition-colors disabled:opacity-50">{t('shell.onboarding.continue')}</button>
            </div>
          </div>
        )}

        {step === 4 && (
          <div className="space-y-6">
            <div>
              <h2 className="text-lg text-text font-medium mb-1">{t('shell.onboarding.morning_title')}</h2>
              <p className="text-text-secondary text-sm mb-4">{t('shell.onboarding.morning_subtitle')}</p>
              <input id="onboarding-morning-time" type="time" aria-label={t('shell.onboarding.morning_title')} value={morningTime} onChange={e => setMorningTime(e.target.value)}
                className="selectable w-full bg-surface-2 border border-border rounded-xl px-4 py-3 text-text focus:border-accent text-xl text-center" />
            </div>
            <div className="flex gap-3">
              <button onClick={() => setStep(3)} className="flex-1 bg-surface-2 text-text font-medium rounded-xl py-3 min-h-[44px] hover:bg-muted transition-colors">{t('common.back')}</button>
              <button onClick={() => setStep(5)} className="flex-[2] bg-accent text-bg font-medium rounded-xl py-3 min-h-[44px] hover:bg-accent-dim transition-colors">{t('shell.onboarding.continue')}</button>
            </div>
          </div>
        )}

        {step === 5 && (
          <div className="space-y-6">
            <div>
              <h2 className="text-lg text-text font-medium mb-1">{t('shell.onboarding.evening_title')}</h2>
              <p className="text-text-secondary text-sm mb-4">{t('shell.onboarding.evening_subtitle')}</p>
              <input id="onboarding-night-time" type="time" aria-label={t('shell.onboarding.evening_title')} value={nightTime} onChange={e => setNightTime(e.target.value)}
                className="selectable w-full bg-surface-2 border border-border rounded-xl px-4 py-3 text-text focus:border-accent text-xl text-center" />
            </div>

            {isIOS && (
              <div className="bg-info/10 border border-info/30 p-4 rounded-xl">
                <p className="text-info text-sm font-medium mb-1">{t('shell.onboarding.ios_title')}</p>
                <p className="text-info/80 text-xs leading-relaxed">
                  {t('shell.onboarding.ios_body')}
                </p>
              </div>
            )}

            <div className="flex gap-3">
              <button onClick={() => setStep(4)} className="flex-1 bg-surface-2 text-text font-medium rounded-xl py-3 min-h-[44px] hover:bg-muted transition-colors">{t('common.back')}</button>
              <button onClick={handleComplete} disabled={loading} aria-label={loading ? t('shell.onboarding.setting_up') : t('shell.onboarding.start')}
                className="flex-[2] bg-accent text-bg font-medium rounded-xl py-3 min-h-[44px] hover:bg-accent-dim transition-colors disabled:opacity-50">
                {loading ? t('shell.onboarding.setting_up') : t('shell.onboarding.start')}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
