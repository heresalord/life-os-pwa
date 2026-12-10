import { useState } from 'react'
import { Plus, X } from 'lucide-react'
import * as Dialog from '@radix-ui/react-dialog'
import { useAuth } from '../../hooks/useAuth'
import { insertRow } from '../../lib/online'
import { showToast } from '../../lib/toast'
import { translateCurrent } from '../../i18n'
import { normalizeError } from '../../lib/errors'
import { queryClient } from '../../lib/queryClient'
import { QK } from '../../lib/queryKeys'
import { useTranslation } from '../../i18n'

const TYPES = ['thought', 'idea', 'worry', 'todo', 'other'] as const

export function InboxFAB() {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  const [type, setType] = useState<typeof TYPES[number]>('thought')
  const [saving, setSaving] = useState(false)
  const { user } = useAuth()

  const handleCapture = async () => {
    if (!text.trim() || !user) return
    setSaving(true)

    const now = new Date().toISOString()
    const item = {
      id: crypto.randomUUID(),
      user_id: user.id,
      text: text.trim(),
      type,
      processed: false,
      processed_at: null,
      processed_to: null,
      archived_at: null,
      captured_at: now,
      updated_at: now,
    }

    try {
      await insertRow('inbox_items', { ...item, deleted_at: null })
    } catch (err) {
      showToast(translateCurrent(normalizeError(err).messageKey), 'error')
      setSaving(false)
      return
    }
    queryClient.invalidateQueries({ queryKey: QK.inboxAll() })

    setText('')
    setType('thought')
    setSaving(false)
    setOpen(false)
  }

  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger asChild>
        <button
          id="inbox-fab"
          aria-label={t('core.inbox.quick_capture')}
          className="fixed bottom-[5.5rem] right-4 z-40 w-14 h-14 rounded-full bg-accent text-bg shadow-lg shadow-accent/30 flex items-center justify-center hover:bg-accent-dim active:scale-95 transition-all"
          style={{ marginBottom: 'env(safe-area-inset-bottom)' }}
        >
          <Plus size={26} strokeWidth={2.5} />
        </button>
      </Dialog.Trigger>

      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-bg/80 backdrop-blur-sm data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0" />
        <Dialog.Content
          className="fixed bottom-0 left-0 right-0 z-50 bg-surface border-t border-border rounded-t-2xl p-5 shadow-2xl data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:slide-out-to-bottom data-[state=open]:slide-in-from-bottom sm:inset-auto sm:left-1/2 sm:-translate-x-1/2 sm:bottom-8 sm:w-full sm:max-w-md sm:rounded-2xl sm:border"
          style={{ paddingBottom: 'max(1.25rem, env(safe-area-inset-bottom))' }}
        >
          <div className="w-10 h-1 rounded-full bg-border mx-auto mb-5 sm:hidden" />

          <div className="flex items-center justify-between mb-4">
            <Dialog.Title className="text-base font-medium text-text">{t('core.inbox.quick_capture')}</Dialog.Title>
            <Dialog.Close aria-label={t('common.close')} className="text-text-muted hover:text-text transition-colors min-h-11 min-w-11 flex items-center justify-center focus-visible:outline-2 focus-visible:outline-accent rounded-lg">
              <X size={18} />
            </Dialog.Close>
          </div>

          <div role="group" aria-label={t('core.inbox.capture_type_label')} className="flex gap-2 flex-wrap mb-4">
            {TYPES.map(typeOption => (
              <button
                key={typeOption}
                type="button"
                aria-pressed={type === typeOption}
                onClick={() => setType(typeOption)}
                className={`px-3 py-1 min-h-11 rounded-full text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-accent ${
                  type === typeOption ? 'bg-accent text-bg' : 'bg-surface-2 text-text-secondary hover:bg-muted'
                }`}
              >
                {t(`core.inbox.type_${typeOption}`)}
              </button>
            ))}
          </div>

          <textarea
            autoFocus
            value={text}
            onChange={e => setText(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) handleCapture() }}
            placeholder={t('core.inbox.mind_placeholder')}
            rows={3}
            className="w-full bg-surface-2 border border-border rounded-xl px-4 py-3 text-text placeholder-text-muted focus:border-accent resize-none transition-colors text-sm"
          />
          {/* Show keyboard shortcut only on devices with a fine pointer (desktop) */}
          <p className="text-xs text-text-muted mt-2 mb-4 hidden [@media(pointer:fine)]:block">{t('core.inbox.shortcut_save')}</p>

          <button aria-label={saving ? t('core.common.saving') : t('core.inbox.capture')}
            onClick={handleCapture}
            disabled={!text.trim() || saving}
            className="w-full bg-accent text-bg font-medium rounded-xl py-3 hover:bg-accent-dim transition-colors disabled:opacity-50"
          >
            {saving ? t('core.common.saving') : t('core.inbox.capture')}
          </button>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
