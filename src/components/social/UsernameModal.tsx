import React, { useState } from 'react'
import { AtSign, X, AlertCircle } from 'lucide-react'
import { useFriendMutations } from '../../hooks/useFriendMutations'
import { useTranslation } from '../../i18n'

interface Props {
  open: boolean
  onClose: () => void
  onSuccess?: (username: string) => void
}

export function UsernameModal({ open, onClose, onSuccess }: Props) {
  const { setUsername } = useFriendMutations()
  const { t } = useTranslation()
  const [usernameInput, setUsernameInput] = useState('')
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  if (!open) return null

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault()
    setErrorMsg(null)

    const cleaned = usernameInput.toLowerCase().trim()
    if (!cleaned) {
      setErrorMsg(t('shell.username.required'))
      return
    }

    if (!/^[a-z0-9_]{3,20}$/.test(cleaned)) {
      setErrorMsg(t('shell.username.invalid'))
      return
    }

    try {
      const saved = await setUsername.mutateAsync(cleaned)
      onSuccess?.(saved)
      onClose()
    } catch (err: unknown) {
      const raw = (err as Error)?.message ?? ''
      console.error('[UsernameModal] set username failed:', err)
      setErrorMsg(/taken|exists|duplicate|unique/i.test(raw) ? t('shell.username.taken') : t('shell.username.failed'))
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-fade-in" onClick={onClose} onKeyDown={e => e.key === 'Escape' && onClose()}>
      <div role="dialog" aria-modal="true" aria-labelledby="username-modal-title" className="bg-surface border border-border rounded-2xl w-full max-w-sm p-6 shadow-2xl space-y-4" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-accent/10 border border-accent/20 flex items-center justify-center text-accent">
              <AtSign size={18} />
            </div>
            <div>
              <h2 id="username-modal-title" className="text-base font-semibold text-text">{t('shell.username.title')}</h2>
              <p className="text-xs text-text-muted">{t('shell.username.subtitle')}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('common.close')}
            className="p-1 min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg text-text-muted hover:text-text hover:bg-surface-2 transition-colors -m-2"
          >
            <X size={16} />
          </button>
        </div>

        <form onSubmit={handleSave} className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="username-input" className="text-xs font-medium text-text-secondary">{t('shell.username.label')}</label>
            <div className="relative">
              <span className="absolute left-3 top-2.5 text-text-muted text-sm select-none">@</span>
              <input
                id="username-input"
                type="text"
                autoComplete="username"
                aria-describedby="username-hint"
                aria-invalid={!!errorMsg}
                value={usernameInput}
                onChange={e => {
                  setUsernameInput(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ''))
                  setErrorMsg(null)
                }}
                placeholder={t('shell.username.placeholder')}
                maxLength={20}
                className="w-full bg-surface-2 border border-border rounded-xl pl-8 pr-3 py-2 min-h-[44px] text-sm text-text placeholder:text-text-muted focus:border-accent"
                autoFocus
              />
            </div>
            <p id="username-hint" className="text-xs text-text-muted">
              {t('shell.username.hint')}
            </p>
          </div>

          {errorMsg && (
            <div role="alert" className="p-3 bg-danger/10 border border-danger/30 rounded-xl text-xs text-danger flex items-center gap-2">
              <AlertCircle size={14} className="flex-shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          <div className="flex items-center gap-2 pt-2">
            <button aria-label={t('common.cancel')}
              type="button"
              onClick={onClose}
              className="flex-1 py-2 px-3 min-h-[44px] rounded-xl border border-border text-xs font-medium text-text-secondary hover:bg-surface-2 transition-colors"
            >
              {t('common.cancel')}
            </button>
            <button aria-label={setUsername.isPending ? t('shell.username.saving') : t('shell.username.claim')}
              type="submit"
              disabled={setUsername.isPending || !usernameInput.trim()}
              className="flex-1 py-2 px-3 min-h-[44px] rounded-xl bg-accent text-white text-xs font-medium hover:bg-accent/90 transition-colors disabled:opacity-50 flex items-center justify-center gap-1.5 shadow-sm"
            >
              {setUsername.isPending ? t('shell.username.saving') : t('shell.username.claim')}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
