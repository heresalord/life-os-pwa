import { useState } from 'react'
import { supabase } from '../../lib/supabase'
import { AuthLayout } from '../../components/auth/AuthLayout'
import { Link, useNavigate } from 'react-router-dom'
import { Eye, EyeOff, User, Mail, Lock, Loader2, AlertCircle, CheckCircle2, ArrowRight } from 'lucide-react'
import { haptic } from '../../lib/haptic'
import { useTranslation } from '../../i18n'

export function SignUpPage() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [name, setName] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [loading, setLoading] = useState(false)
  const [msg, setMsg] = useState<{ text: string; type: 'error' | 'success' | '' }>({ text: '', type: '' })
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


  const handleSignUp = async (e: React.FormEvent) => {
    e.preventDefault()
    haptic('light')
    setLoading(true)
    setMsg({ text: '', type: '' })

    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: { data: { full_name: name } },
    })

    if (error) {
      haptic('error')
      setMsg({ text: localizeAuthError(error.message), type: 'error' })
    } else if (data.user && !data.session) {
      // Email confirmation required
      haptic('success')
      setMsg({
        text: t('shell.auth.account_created'),
        type: 'success',
      })
    } else if (data.session) {
      // Auto-confirmed — navigate to onboarding directly
      haptic('success')
      navigate('/onboarding', { replace: true })
    }

    setLoading(false)
  }

  return (
    <AuthLayout title={t('shell.auth.signup_title')} subtitle={t('shell.auth.signup_subtitle')}>
      {/* Message Banner */}
      {msg.text && (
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
      )}

      <form onSubmit={handleSignUp} className="space-y-3.5">
        <div>
          <label
            htmlFor="signup-name"
            className="flex items-center gap-1.5 text-xs font-semibold text-text-secondary mb-1.5"
          >
            <User size={13} className="text-text-muted" aria-hidden="true" /> {t('shell.auth.display_name')}
          </label>
          <input
            id="signup-name"
            type="text"
            required
            autoComplete="name"
            value={name}
            onChange={e => setName(e.target.value)}
            placeholder={t('shell.auth.display_name_placeholder')}
            className="w-full bg-surface-2/70 border border-border/80 rounded-xl px-3.5 h-11 text-[15px] text-text placeholder-text-muted focus:bg-surface focus:border-accent focus:ring-2 focus:ring-accent/20 transition-all duration-150"
          />
        </div>

        <div>
          <label
            htmlFor="signup-email"
            className="flex items-center gap-1.5 text-xs font-semibold text-text-secondary mb-1.5"
          >
            <Mail size={13} className="text-text-muted" aria-hidden="true" /> {t('shell.auth.email')}
          </label>
          <input
            id="signup-email"
            type="email"
            required
            autoComplete="email"
            value={email}
            onChange={e => setEmail(e.target.value)}
            placeholder="name@example.com"
            className="w-full bg-surface-2/70 border border-border/80 rounded-xl px-3.5 h-11 text-[15px] text-text placeholder-text-muted focus:bg-surface focus:border-accent focus:ring-2 focus:ring-accent/20 transition-all duration-150"
          />
        </div>

        <div>
          <label
            htmlFor="signup-password"
            className="flex items-center gap-1.5 text-xs font-semibold text-text-secondary mb-1.5"
          >
            <Lock size={13} className="text-text-muted" aria-hidden="true" /> {t('shell.auth.password')}
          </label>
          <div className="relative">
            <input
              id="signup-password"
              type={showPassword ? 'text' : 'password'}
              required
              autoComplete="new-password"
              minLength={6}
              value={password}
              onChange={e => setPassword(e.target.value)}
              placeholder={t('shell.auth.min_chars', { count: 12 })}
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
          id="signup-submit"
          disabled={loading}
          className="w-full h-11 bg-accent text-bg font-semibold rounded-xl text-sm shadow-sm hover:bg-accent-dim active:scale-[0.98] transition-all disabled:opacity-50 mt-3 flex items-center justify-center gap-2 cursor-pointer"
        >
          {loading ? (
            <>
              <Loader2 size={16} className="animate-spin" />
              <span>{t('shell.auth.creating_account')}</span>
            </>
          ) : (
            <>
              <span>{t('shell.auth.sign_up')}</span>
              <ArrowRight size={15} />
            </>
          )}
        </button>
      </form>

      {/* Switch to Sign In */}
      <div className="mt-5 pt-3.5 border-t border-border/50 text-center">
        <p className="text-xs text-text-secondary">
          {t('shell.auth.have_account')}{' '}
          <Link
            to="/signin"
            onClick={() => haptic('light')}
            className="font-semibold text-accent hover:text-accent-dim transition-colors inline-flex items-center gap-0.5 hover:underline cursor-pointer"
          >
            {t('shell.auth.sign_in')}
          </Link>
        </p>
      </div>
    </AuthLayout>
  )
}
