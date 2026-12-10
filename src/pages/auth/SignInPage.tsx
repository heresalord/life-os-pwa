import { useState } from 'react'
import { supabase } from '../../lib/supabase'
import { AuthLayout } from '../../components/auth/AuthLayout'
import { Link, useNavigate } from 'react-router-dom'
import {
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Mail,
  Sparkles,
  Loader2,
  AlertCircle,
  CheckCircle2,
  ArrowRight,
  ArrowLeft,
} from 'lucide-react'
import { haptic } from '../../lib/haptic'
import { useTranslation } from '../../i18n'

type AuthView = 'signin' | 'magic' | 'recovery'

export function SignInPage() {
  // 'signin' = email+password form, 'magic' = magic link, 'recovery' = key login
  const [view, setView] = useState<AuthView>('signin')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [recoveryPhrase, setRecoveryPhrase] = useState('')
  const [recoveryNewPassword, setRecoveryNewPassword] = useState('')
  const [showRecoveryPassword, setShowRecoveryPassword] = useState(false)
  const [loading, setLoading] = useState(false)
  const [msg, setMsg] = useState<{ text: string; type: 'error' | 'success' | '' }>({
    text: '',
    type: '',
  })
  const navigate = useNavigate()
  const { t } = useTranslation()
  // Map raw server/auth errors to localized copy; never surface server text.
  const localizeAuthError = (raw: string | undefined): string => {
    const message = (raw ?? '').toLowerCase()
    if (/invalid login credentials|invalid email or password/.test(message)) return t('shell.errors.invalid_credentials')
    if (/email not confirmed|not confirmed/.test(message)) return t('shell.errors.email_not_confirmed')
    if (/already registered|already exists|user already/.test(message)) return t('shell.errors.user_exists')
    if (/invalid email|unable to validate email|email address.*invalid/.test(message)) return t('shell.errors.invalid_email')
    if (/same password|different from/.test(message)) return t('shell.errors.same_password')
    const minMatch = message.match(/at least (\d+) characters/)
    if (/password/.test(message) && minMatch) return t('shell.errors.weak_password', { count: Number(minMatch[1]) })
    if (/rate limit|too many requests|over.*limit/.test(message)) return t('shell.errors.rate_limited')
    if (/fetch|network|connection/.test(message)) return t('shell.errors.network')
    if (/session|jwt|token.*expired/.test(message)) return t('shell.errors.session_expired')
    return t('shell.errors.generic')
  }


  const clearMsg = () => setMsg({ text: '', type: '' })

  const handleEmailSignIn = async (e: React.FormEvent) => {
    e.preventDefault()
    haptic('light')
    setLoading(true)
    clearMsg()
    const { error } = await supabase.auth.signInWithPassword({ email, password })
    if (error) {
      haptic('error')
      setMsg({ text: localizeAuthError(error.message), type: 'error' })
    } else {
      haptic('success')
      navigate('/')
    }
    setLoading(false)
  }

  const handleMagicLink = async (e: React.FormEvent) => {
    e.preventDefault()
    haptic('light')
    setLoading(true)
    clearMsg()
    const { error } = await supabase.auth.signInWithOtp({ email })
    if (error) {
      haptic('error')
      setMsg({ text: localizeAuthError(error.message), type: 'error' })
    } else {
      haptic('success')
      setMsg({ text: t('shell.auth.magic_sent'), type: 'success' })
    }
    setLoading(false)
  }

  const handleRecoverySignIn = async (e: React.FormEvent) => {
    e.preventDefault()
    haptic('light')
    setLoading(true)
    clearMsg()

    const words = recoveryPhrase.trim().toLowerCase().split(/\s+/).filter(Boolean)
    if (words.length !== 12) {
      haptic('error')
      setMsg({
        text: t('shell.auth.recovery_words_required', { count: words.length }),
        type: 'error',
      })
      setLoading(false)
      return
    }

    if (recoveryNewPassword.length < 12) {
      haptic('error')
      setMsg({ text: t('shell.auth.new_password_min', { count: 12 }), type: 'error' })
      setLoading(false)
      return
    }

    try {
      const normalizedEmail = email.trim().toLowerCase()
      const { data, error: fnErr } = await supabase.functions.invoke('recover-account', {
        body: {
          email: normalizedEmail,
          phrase: words.join(' '),
          new_password: recoveryNewPassword,
        },
      })

      if (fnErr || !data?.ok) {
        let serverError = ''
        if (data?.error && typeof data.error === 'string') {
          serverError = data.error
        } else if (fnErr) {
          try {
            const ctx = (fnErr as { context?: Response }).context
            if (ctx && typeof ctx.json === 'function') {
              const body = await ctx.json()
              if (body?.error) serverError = String(body.error)
            }
          } catch {
            // fallback to generic message
          }
        }
        const errMessage = /invalid|not found|mismatch/i.test(serverError)
          ? t('shell.auth.invalid_recovery')
          : serverError
            ? localizeAuthError(serverError)
            : t('shell.auth.invalid_recovery')
        haptic('error')
        setMsg({ text: errMessage, type: 'error' })
        return
      }

      const { error: signInErr } = await supabase.auth.signInWithPassword({
        email: normalizedEmail,
        password: recoveryNewPassword,
      })

      if (!signInErr) {
        haptic('success')
        navigate('/')
        return
      }

      haptic('success')
      setMsg({
        text: t('shell.auth.password_updated_sign_in'),
        type: 'success',
      })
      setView('signin')
    } catch {
      haptic('error')
      setMsg({
        text: t('shell.auth.recovery_failed'),
        type: 'error',
      })
    } finally {
      setLoading(false)
    }
  }

  const recoveryWordsCount = recoveryPhrase.trim()
    ? recoveryPhrase.trim().toLowerCase().split(/\s+/).length
    : 0

  // ── Message Banner ─────────────────────────────────────────────────────────
  const MessageBanner = () =>
    msg.text ? (
      <div
        role={msg.type === 'error' ? 'alert' : 'status'}
        className={`p-3.5 rounded-2xl mb-5 text-xs sm:text-sm flex items-start gap-2.5 transition-all duration-200 ${
          msg.type === 'error'
            ? 'bg-danger/10 border border-danger/25 text-danger font-medium'
            : 'bg-success/10 border border-success/25 text-success font-medium'
        }`}
      >
        {msg.type === 'error' ? (
          <AlertCircle size={16} className="shrink-0 mt-0.5" />
        ) : (
          <CheckCircle2 size={16} className="shrink-0 mt-0.5" />
        )}
        <span className="leading-snug">{msg.text}</span>
      </div>
    ) : null

  // ─────────────────────────────────────────────────────────────────────────
  // VIEW: Magic Link
  // ─────────────────────────────────────────────────────────────────────────
  if (view === 'magic') {
    return (
      <AuthLayout title={t('shell.auth.magic_title')} subtitle={t('shell.auth.magic_subtitle')}>
        <button
          type="button"
          onClick={() => { haptic('light'); setView('signin'); clearMsg() }}
          className="flex items-center gap-1.5 text-xs font-semibold text-text-muted hover:text-text mb-5 transition-colors cursor-pointer min-h-[44px] pr-2 -mt-2"
        >
          <ArrowLeft size={14} aria-hidden="true" /> {t('shell.auth.back_to_sign_in')}
        </button>

        <MessageBanner />

        <form onSubmit={handleMagicLink} className="space-y-3.5">
          <div className="bg-surface-2/70 border border-border/70 rounded-2xl p-3.5 text-xs text-text-secondary leading-relaxed flex items-start gap-2.5">
            <Sparkles size={16} className="text-accent shrink-0 mt-0.5" />
            <span>{t('shell.auth.magic_body')}</span>
          </div>

          <div>
            <label
              htmlFor="magic-email"
              className="flex items-center gap-1.5 text-xs font-semibold text-text-secondary mb-1.5"
            >
              <Mail size={13} className="text-text-muted" aria-hidden="true" /> {t('shell.auth.email')}
            </label>
            <input
              id="magic-email"
              type="email"
              required
              autoComplete="email"
              placeholder="name@example.com"
              value={email}
              onChange={e => setEmail(e.target.value)}
              className="w-full bg-surface-2/70 border border-border/80 rounded-xl px-3.5 h-11 text-[15px] text-text placeholder-text-muted focus:bg-surface focus:border-accent focus:ring-2 focus:ring-accent/20 transition-all duration-150"
            />
          </div>

          <button
            type="submit"
            id="magic-submit"
            disabled={loading || !email}
            className="w-full h-11 bg-accent text-bg font-semibold rounded-xl text-sm shadow-sm hover:bg-accent-dim active:scale-[0.98] transition-all disabled:opacity-50 flex items-center justify-center gap-2 cursor-pointer"
          >
            {loading ? (
              <>
                <Loader2 size={16} className="animate-spin" />
                <span>{t('shell.auth.sending_link')}</span>
              </>
            ) : (
              <>
                <Sparkles size={15} />
                <span>{t('shell.auth.send_magic')}</span>
              </>
            )}
          </button>
        </form>

        <div className="mt-5 pt-3.5 border-t border-border/50 text-center">
          <p className="text-xs text-text-secondary">
            {t('shell.auth.no_account')}{' '}
            <Link
              to="/signup"
              onClick={() => haptic('light')}
              className="font-semibold text-accent hover:text-accent-dim transition-colors hover:underline cursor-pointer"
            >
              {t('shell.auth.create_account')}
            </Link>
          </p>
        </div>
      </AuthLayout>
    )
  }

  // ─────────────────────────────────────────────────────────────────────────
  // VIEW: Recovery Key Login (accessible only via "Forgot password?")
  // ─────────────────────────────────────────────────────────────────────────
  if (view === 'recovery') {
    return (
      <AuthLayout title={t('shell.auth.recovery_title')} subtitle={t('shell.auth.recovery_subtitle')}>
        <button
          type="button"
          onClick={() => { haptic('light'); setView('signin'); clearMsg() }}
          className="flex items-center gap-1.5 text-xs font-semibold text-text-muted hover:text-text mb-5 transition-colors cursor-pointer min-h-[44px] pr-2 -mt-2"
        >
          <ArrowLeft size={14} aria-hidden="true" /> {t('shell.auth.back_to_sign_in')}
        </button>

        <MessageBanner />

        <form onSubmit={handleRecoverySignIn} className="space-y-3.5">
          <div className="bg-amber-500/10 border border-amber-500/25 rounded-2xl p-3.5 text-xs text-text-secondary leading-relaxed">
            <p className="flex items-center gap-1.5 font-bold text-amber-700 dark:text-amber-400 mb-1">
              <KeyRound size={14} aria-hidden="true" /> {t('shell.auth.recovery_heading')}
            </p>
            {t('shell.auth.recovery_body')}
          </div>

          <div>
            <label
              htmlFor="recovery-email"
              className="flex items-center gap-1.5 text-xs font-semibold text-text-secondary mb-1.5"
            >
              <Mail size={13} className="text-text-muted" aria-hidden="true" /> {t('shell.auth.account_email')}
            </label>
            <input
              id="recovery-email"
              type="email"
              required
              autoComplete="email"
              placeholder="name@example.com"
              value={email}
              onChange={e => setEmail(e.target.value)}
              className="w-full bg-surface-2/70 border border-border/80 rounded-xl px-3.5 h-11 text-[15px] text-text placeholder-text-muted focus:bg-surface focus:border-accent focus:ring-2 focus:ring-accent/20 transition-all duration-150"
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label
                htmlFor="recovery-phrase"
                className="flex items-center gap-1.5 text-xs font-semibold text-text-secondary"
              >
                <KeyRound size={13} className="text-text-muted" aria-hidden="true" /> {t('shell.auth.recovery_phrase')}
              </label>
              <span
                className={`text-xs font-semibold px-2 py-0.5 rounded-full ${
                  recoveryWordsCount === 12
                    ? 'bg-success/15 text-success'
                    : 'bg-surface-2 text-text-muted'
                }`}
              >
                {t('shell.auth.words_count', { count: recoveryWordsCount })}
              </span>
            </div>
            <textarea
              id="recovery-phrase"
              required
              rows={3}
              placeholder="word1 word2 word3 ... word12"
              value={recoveryPhrase}
              onChange={e => setRecoveryPhrase(e.target.value)}
              className="w-full bg-surface-2/70 border border-border/80 rounded-xl px-3.5 py-2.5 text-xs text-text font-mono placeholder-text-muted focus:bg-surface focus:border-accent focus:ring-2 focus:ring-accent/20 transition-all duration-150 resize-none leading-relaxed"
            />
          </div>

          <div>
            <label
              htmlFor="recovery-new-password"
              className="flex items-center gap-1.5 text-xs font-semibold text-text-secondary mb-1.5"
            >
              <Lock size={13} className="text-text-muted" aria-hidden="true" /> {t('shell.auth.set_new_password')}
            </label>
            <div className="relative">
              <input
                id="recovery-new-password"
                type={showRecoveryPassword ? 'text' : 'password'}
                required
                minLength={12}
                autoComplete="new-password"
                placeholder={t('shell.auth.min_chars', { count: 12 })}
                value={recoveryNewPassword}
                onChange={e => setRecoveryNewPassword(e.target.value)}
                className="w-full bg-surface-2/70 border border-border/80 rounded-xl px-3.5 h-11 pr-11 text-[15px] text-text placeholder-text-muted focus:bg-surface focus:border-accent focus:ring-2 focus:ring-accent/20 transition-all duration-150"
              />
              <button
                type="button"
                onClick={() => {
                  haptic('light')
                  setShowRecoveryPassword(v => !v)
                }}
                className="absolute right-1 top-1/2 -translate-y-1/2 p-1 w-10 h-10 flex items-center justify-center text-text-muted hover:text-text-secondary rounded-lg transition-colors cursor-pointer"
                aria-label={showRecoveryPassword ? t('shell.auth.hide_password') : t('shell.auth.show_password')}
                aria-pressed={showRecoveryPassword}
              >
                {showRecoveryPassword ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={loading || !recoveryPhrase || !email}
            className="w-full h-11 bg-accent text-bg font-semibold rounded-xl text-sm shadow-sm hover:bg-accent-dim active:scale-[0.98] transition-all disabled:opacity-50 flex items-center justify-center gap-2 cursor-pointer"
          >
            {loading ? (
              <>
                <Loader2 size={16} className="animate-spin" />
                <span>{t('shell.auth.verifying_phrase')}</span>
              </>
            ) : (
              <>
                <Lock size={15} />
                <span>{t('shell.auth.restore_sign_in')}</span>
              </>
            )}
          </button>
        </form>
      </AuthLayout>
    )
  }

  // ─────────────────────────────────────────────────────────────────────────
  // VIEW: Default — Email + Password sign in
  // ─────────────────────────────────────────────────────────────────────────
  return (
    <AuthLayout title={t('shell.auth.welcome_back')} subtitle={t('shell.auth.sign_in_subtitle')}>
      <MessageBanner />

      <form onSubmit={handleEmailSignIn} className="space-y-3.5">
        <div>
          <label
            htmlFor="signin-email"
            className="flex items-center gap-1.5 text-xs font-semibold text-text-secondary mb-1.5"
          >
            <Mail size={13} className="text-text-muted" aria-hidden="true" /> {t('shell.auth.email')}
          </label>
          <input
            id="signin-email"
            type="email"
            required
            autoComplete="email"
            placeholder="name@example.com"
            value={email}
            onChange={e => setEmail(e.target.value)}
            className="w-full bg-surface-2/70 border border-border/80 rounded-xl px-3.5 h-11 text-[15px] text-text placeholder-text-muted focus:bg-surface focus:border-accent focus:ring-2 focus:ring-accent/20 transition-all duration-150"
          />
        </div>

        <div>
          <div className="flex items-center justify-between mb-1.5">
            <label
              htmlFor="signin-password"
              className="flex items-center gap-1.5 text-xs font-semibold text-text-secondary"
            >
              <Lock size={13} className="text-text-muted" aria-hidden="true" /> {t('shell.auth.password')}
            </label>
            <button
              type="button"
              onClick={() => {
                haptic('light')
                setView('recovery')
                clearMsg()
              }}
              className="text-xs font-semibold text-accent hover:text-accent-dim hover:underline transition-colors cursor-pointer h-8 px-1 -my-1"
            >
              {t('shell.auth.forgot_password')}
            </button>
          </div>
          <div className="relative">
            <input
              id="signin-password"
              type={showPassword ? 'text' : 'password'}
              required
              autoComplete="current-password"
              placeholder="••••••••"
              value={password}
              onChange={e => setPassword(e.target.value)}
              className="w-full bg-surface-2/70 border border-border/80 rounded-xl px-3.5 h-11 pr-11 text-[15px] text-text placeholder-text-muted focus:bg-surface focus:border-accent focus:ring-2 focus:ring-accent/20 transition-all duration-150"
            />
            <button
              type="button"
              onClick={() => {
                haptic('light')
                setShowPassword(v => !v)
              }}
              className="absolute right-1 top-1/2 -translate-y-1/2 p-1 w-10 h-10 flex items-center justify-center text-text-muted hover:text-text-secondary rounded-lg transition-colors cursor-pointer"
              aria-label={showPassword ? t('shell.auth.hide_password') : t('shell.auth.show_password')}
              aria-pressed={showPassword}
            >
              {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
            </button>
          </div>
        </div>

        <button
          type="submit"
          id="signin-submit"
          disabled={loading}
          className="w-full h-11 bg-accent text-bg font-semibold rounded-xl text-sm shadow-sm hover:bg-accent-dim active:scale-[0.98] transition-all disabled:opacity-50 mt-3 flex items-center justify-center gap-2 cursor-pointer"
        >
          {loading ? (
            <>
              <Loader2 size={16} className="animate-spin" />
              <span>{t('shell.auth.signing_in')}</span>
            </>
          ) : (
            <>
              <span>{t('shell.auth.sign_in')}</span>
              <ArrowRight size={15} />
            </>
          )}
        </button>
      </form>

      {/* Secondary action — Magic Link */}
      <button
        type="button"
        onClick={() => { haptic('light'); setView('magic'); clearMsg() }}
        className="mt-3 w-full h-11 flex items-center justify-center gap-2 rounded-xl border border-border/80 bg-surface-2/50 hover:bg-surface-2 text-xs font-semibold text-text-secondary hover:text-text transition-all cursor-pointer"
      >
        <Sparkles size={13} className="text-accent" />
        {t('shell.auth.sign_in_magic')}
      </button>

      {/* Switch to Sign Up */}
      <div className="mt-5 pt-3.5 border-t border-border/50 text-center">
        <p className="text-xs text-text-secondary">
          {t('shell.auth.no_account_yet')}{' '}
          <Link
            to="/signup"
            onClick={() => haptic('light')}
            className="font-semibold text-accent hover:text-accent-dim transition-colors hover:underline cursor-pointer"
          >
            {t('shell.auth.create_account')}
          </Link>
        </p>
      </div>
    </AuthLayout>
  )
}
