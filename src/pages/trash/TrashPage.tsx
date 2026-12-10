import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Trash2, RotateCcw, ArrowLeft, FileText, CheckCircle2 } from 'lucide-react'
import { table, throwIfError } from '../../lib/online'
import { useAuth } from '../../hooks/useAuth'
import { useQuery } from '@tanstack/react-query'
import { useNoteMutations } from '../../hooks/useNoteMutations'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import type { Note } from '../../types/models'
import { useTranslation } from '../../i18n'

export function TrashPage() {
  const { t, formatDateTime } = useTranslation()
  const navigate = useNavigate()
  const { user } = useAuth()
  const { restoreNote, permanentDeleteNote } = useNoteMutations()

  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)
  const [successMsg, setSuccessMsg] = useState<string | null>(null)

  // Fetch soft-deleted notes from Supabase
  const { data: deletedNotes = [], isLoading, refetch } = useQuery({
    queryKey: ['trash', 'notes', user?.id],
    enabled: !!user,
    queryFn: async () => {
      const { data, error } = await table('notes')
        .select('*')
        .eq('user_id', user!.id)
        .not('deleted_at', 'is', null)
        .order('deleted_at', { ascending: false })
      throwIfError(error)
      return (data ?? []) as Note[]
    },
  })

  const handleRestore = async (note: Note) => {
    await restoreNote.mutateAsync(note.id)
    setSuccessMsg(t('core.trash.restored', { title: note.title || t('core.common.untitled') }))
    setTimeout(() => setSuccessMsg(null), 3000)
    void refetch()
  }

  const handlePermanentDelete = async () => {
    if (!confirmDeleteId) return
    await permanentDeleteNote.mutateAsync(confirmDeleteId)
    setConfirmDeleteId(null)
    setSuccessMsg(t('core.trash.permanently_deleted'))
    setTimeout(() => setSuccessMsg(null), 3000)
    void refetch()
  }

  return (
    <div className="max-w-2xl mx-auto space-y-6 pb-12">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <button
            type="button"
            aria-label={t('core.trash.back')}
            onClick={() => navigate(-1)}
            className="p-2 min-h-11 min-w-11 flex items-center justify-center rounded-xl text-text-muted hover:text-text hover:bg-surface border border-border transition-colors focus-visible:outline-2 focus-visible:outline-accent"
          >
            <ArrowLeft size={16} />
          </button>
          <div>
            <h1 className="text-xl font-bold text-text">{t('core.trash.title')}</h1>
            <p className="text-xs text-text-muted">
              {t('core.trash.subtitle')}
            </p>
          </div>
        </div>
      </div>

      {successMsg && (
        <div role="status" className="p-3 bg-success/10 border border-success/30 rounded-xl text-xs text-success flex items-center gap-2">
          <CheckCircle2 size={14} />
          <span>{successMsg}</span>
        </div>
      )}

      {/* Note list */}
      {isLoading ? (
        <div className="p-12 text-center text-xs text-text-muted">{t('core.trash.loading')}</div>
      ) : deletedNotes.length === 0 ? (
        <div className="p-12 bg-surface border border-border rounded-2xl text-center space-y-2">
          <div className="w-10 h-10 rounded-full bg-surface-2 flex items-center justify-center mx-auto text-text-muted">
            <Trash2 size={20} />
          </div>
          <p className="text-sm font-medium text-text">{t('core.trash.empty')}</p>
          <p className="text-xs text-text-muted">{t('core.trash.empty_hint')}</p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {deletedNotes.map(note => {
            const deletedDate = note.deleted_at
              ? formatDateTime(note.deleted_at)
              : t('core.trash.unknown_date')
            const isLocked = !!(note as { pin_hash?: string | null }).pin_hash

            return (
              <div
                key={note.id}
                className="p-4 bg-surface border border-border rounded-2xl flex items-center justify-between gap-4 hover:border-border/80 transition-colors"
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-center gap-2">
                    <FileText size={15} className="text-text-muted flex-shrink-0" />
                    <h3 className="text-sm font-medium text-text truncate">
                      {note.title || t('core.common.untitled')}
                    </h3>
                  </div>
                  <p className="text-xs text-text-muted line-clamp-1">
                    {isLocked ? t('core.trash.locked_preview') : (note.content?.replace(/<[^>]*>/g, '').trim() || t('core.trash.no_preview'))}
                  </p>
                  <p className="text-xs text-text-muted/80">{t('core.trash.deleted_on', { date: deletedDate })}</p>
                </div>

                <div className="flex items-center gap-2 flex-shrink-0">
                  <button
                    onClick={() => handleRestore(note)}
                    aria-label={t('core.trash.restore_named', { title: note.title || t('core.common.untitled') })} title={t('common.restore')}
                    className="p-2 rounded-xl bg-accent/10 border border-accent/20 text-accent hover:bg-accent/20 text-xs font-medium flex items-center gap-1.5 transition-colors"
                  >
                    <RotateCcw size={14} />
                    <span>{t('common.restore')}</span>
                  </button>

                  <button
                    onClick={() => setConfirmDeleteId(note.id)}
                    aria-label={t('core.trash.delete_forever_named', { title: note.title || t('core.common.untitled') })} title={t('core.trash.delete_forever')}
                    className="p-2 rounded-xl bg-danger/10 border border-danger/20 text-danger hover:bg-danger/20 text-xs font-medium flex items-center gap-1.5 transition-colors"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>
            )
          })}
        </div>
      )}

      {/* Confirmation dialog for permanent delete */}
      <ConfirmDialog
        open={!!confirmDeleteId}
        title={t('core.trash.confirm_title')}
        message={t('core.trash.confirm_message')}
        confirmLabel={t('core.trash.delete_forever')}
        cancelLabel={t('common.cancel')}
        danger
        onConfirm={handlePermanentDelete}
        onCancel={() => setConfirmDeleteId(null)}
      />
    </div>
  )
}
