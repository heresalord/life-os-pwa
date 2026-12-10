import React from 'react'
import { Sun, Moon } from 'lucide-react'
import { useAppStore } from '../../store/useAppStore'
import { haptic } from '../../lib/haptic'
import { useTranslation } from '../../i18n'

export function AuthLayout({
  children,
  title,
  subtitle,
}: {
  children: React.ReactNode
  title?: string
  subtitle?: string
}) {
  const { theme, setTheme } = useAppStore()
  const { t, locale, setLocale } = useTranslation()

  const toggleTheme = () => {
    haptic('light')
    setTheme(theme === 'light' ? 'dark' : 'light')
  }

  return (
    <div className="relative min-h-[100dvh] flex flex-col justify-between overflow-x-hidden bg-bg text-text selection:bg-accent/20 transition-colors duration-300">
      {/* Decorative ambient background glows */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-24 left-1/2 -translate-x-1/2 w-[540px] h-[340px] rounded-full blur-3xl opacity-40 dark:opacity-20"
        style={{
          background: 'radial-gradient(circle, var(--theme-accent) 0%, transparent 70%)',
        }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-20 -right-20 w-80 h-80 rounded-full blur-3xl opacity-30 dark:opacity-15"
        style={{
          background: 'radial-gradient(circle, var(--theme-accent) 0%, transparent 70%)',
        }}
      />

      {/* Top action bar (theme switch & safe area spacer) */}
      <header className="w-full max-w-md mx-auto px-4 pt-3 flex items-center justify-between gap-2 z-20">
        <div
          role="group"
          aria-label={t('shell.auth.language')}
          className="flex items-center rounded-full bg-surface/80 border border-border/80 p-0.5 shadow-2xs"
        >
          {(['en', 'fr'] as const).map(code => (
            <button
              key={code}
              type="button"
              lang={code}
              aria-pressed={locale === code}
              aria-label={code === 'en' ? 'English' : 'Français'}
              onClick={() => { haptic('light'); setLocale(code) }}
              className={`h-8 min-h-8 px-2.5 rounded-full text-[13px] font-semibold transition-colors cursor-pointer ${locale === code ? 'bg-accent text-bg' : 'text-text-secondary hover:text-text'}`}
            >
              {code === 'en' ? 'EN' : 'FR'}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={toggleTheme}
          aria-label={theme === 'light' ? t('shell.auth.switch_to_dark') : t('shell.auth.switch_to_light')}
          title={t('shell.auth.toggle_theme')}
          className="w-9 h-9 min-h-9 rounded-full bg-surface/80 hover:bg-surface-2 border border-border/80 text-text-secondary hover:text-text transition-all duration-200 shadow-2xs cursor-pointer active:scale-95 flex items-center justify-center"
        >
          {theme === 'light' ? <Moon size={15} aria-hidden="true" /> : <Sun size={15} aria-hidden="true" />}
        </button>
      </header>

      {/* Scrollable card container */}
      <main className="flex-1 flex flex-col items-center justify-start sm:justify-center px-4 pt-8 pb-4 sm:py-8 z-10 w-full max-w-md mx-auto">
        {/* Frosted Glass Card */}
        <div className="w-full bg-surface/90 backdrop-blur-2xl border border-border/80 rounded-[24px] p-5 sm:p-7 shadow-card dark:shadow-modal transition-all duration-300">
          {/* Brand Header */}
          <div className="flex flex-col items-center text-center mb-5">
            <div className="relative mb-2.5 group">
              <div className="w-11 h-11 rounded-[14px] p-0.5 shadow-md flex items-center justify-center transition-transform duration-300 group-hover:scale-105 bg-gradient-to-br from-accent/30 to-accent/10 border border-accent/30">
                <img
                  src="/favicon.svg"
                  alt="Kairo"
                  className="w-full h-full rounded-[12px] object-cover"
                />
              </div>
            </div>

            <h1 className="text-[26px] leading-tight font-display font-bold text-text tracking-tight">
              Kairo
            </h1>

            {title && (
              <h2 className="text-base font-semibold text-text mt-2 tracking-tight">
                {title}
              </h2>
            )}
            {subtitle && (
              <p className="mt-1 text-[13px] text-text-secondary max-w-xs leading-snug">
                {subtitle}
              </p>
            )}
          </div>

          {/* Form / Content Slot */}
          {children}
        </div>
      </main>

      {/* Safe area bottom footer */}
      <footer className="py-2 text-center text-xs text-text-muted/80 z-10">
        <span style={{ height: 'env(safe-area-inset-bottom, 0px)', display: 'block' }} />
      </footer>
    </div>
  )
}
