import { Download } from 'lucide-react'
import { useAuth } from '../hooks/useAuth'
import { exportTableCSV } from '../lib/exportUtils'
import { haptic } from '../lib/haptic'
import { showToast } from '../lib/toast'
import { translateCurrent } from '../i18n'
import { useTranslation } from '../i18n'

/**
 * A small icon button dropped into a module's header that exports that
 * module's table to CSV. Shared across Tasks, Notes, Books, Goals, Agenda,
 * and Inbox so every module gets the same export affordance and behavior.
 */
export function ExportButton({
  table,
  label,
  className = '',
}: {
  table: string
  label: string
  className?: string
}) {
  const { user } = useAuth()
  const { t } = useTranslation()
  const exportLabel = t('shell.export.csv_label', { label })
  return (
    <button
      onClick={async () => { haptic('light'); if (!user || !(await exportTableCSV(user.id, table, label))) showToast(translateCurrent('common.nothing_to_export')) }}
      title={exportLabel}
      aria-label={exportLabel}
      className={`w-11 h-11 flex items-center justify-center rounded-xl bg-surface-2 border border-border text-text-secondary hover:text-text hover:border-text-muted transition-colors flex-shrink-0 ${className}`}
    >
      <Download size={15} />
    </button>
  )
}
