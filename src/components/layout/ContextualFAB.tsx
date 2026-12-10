import { useLocation } from 'react-router-dom'
import { Plus } from 'lucide-react'
import { useAppStore } from '../../store/useAppStore'
import { hapticLight } from '../../lib/haptics'
import { ROUTES_WITH_ADD_ACTION } from '../../lib/constants'
import { useTranslation } from '../../i18n'

export function ContextualFAB() {
  const location = useLocation()
  const { t } = useTranslation()

  // Only show floating add button on pages with an actionable add workflow
  const shouldShow = ROUTES_WITH_ADD_ACTION.has(location.pathname)

  if (!shouldShow) return null

  const handleClick = () => {
    hapticLight()
    useAppStore.getState().triggerHeaderAdd()
  }

  return (
    <button
      id="contextual-fab"
      onClick={handleClick}
      aria-label={t('shell.nav.add_item')}
      className="fixed bottom-[4.75rem] right-4 z-40 w-12 h-12 rounded-full bg-accent text-bg shadow-md shadow-accent/25 flex items-center justify-center hover:bg-accent-dim active:scale-95 transition-all"
      style={{ marginBottom: 'env(safe-area-inset-bottom)' }}
    >
      <Plus size={24} strokeWidth={2.5} />
    </button>
  )
}
