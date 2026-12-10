import React, { useRef, useState } from 'react'
import { Trash2, Pencil } from 'lucide-react'
import * as Dialog from '@radix-ui/react-dialog'
import { EditTransactionModal } from './EditTransactionModal'
import type { Transaction } from '../../types/models'
import clsx from 'clsx'
import { useTranslation } from '../../i18n'

interface TransactionItemProps {
  transaction: Transaction
  onDelete: (id: string) => void
  currency: string
}

export function TransactionItem({ transaction, onDelete, currency }: TransactionItemProps) {
  const { t, formatCurrency, formatDate, formatTime } = useTranslation()
  const categoryLabel = t(`domains.finance.categories.${transaction.category}`, transaction.category)
  const [swiped, setSwiped] = useState(false)
  const [editOpen, setEditOpen] = useState(false)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const touchStartX = useRef<number | null>(null)

  const handleTouchStart = (e: React.TouchEvent) => { touchStartX.current = e.touches[0].clientX }
  const handleTouchMove  = (e: React.TouchEvent) => {
    if (!touchStartX.current) return
    const diff = touchStartX.current - e.touches[0].clientX
    if (diff > 50)  setSwiped(true)
    if (diff < -50) setSwiped(false)
  }
  const handleTouchEnd = () => { touchStartX.current = null }

  const isIncome = transaction.type === 'income'
  const isAdjustment = transaction.type === 'adjustment'
  const adjPositive = isAdjustment && Number(transaction.amount) >= 0

  // Extract time from created_at for display
  const timeStr = transaction.created_at
    ? formatTime(new Date(transaction.created_at))
    : null
  const signedAmount = isAdjustment
    ? `${Number(transaction.amount) >= 0 ? '+' : ''}${formatCurrency(Number(transaction.amount), currency)}`
    : `${isIncome ? '+' : '-'}${formatCurrency(Math.abs(Number(transaction.amount)), currency)}`

  return (
    <>
      <div className="relative overflow-hidden rounded-xl bg-surface border border-border group">
        {/* Swipe-reveal action buttons */}
        <div className="absolute inset-y-0 right-0 flex items-center gap-1 px-3 bg-surface-2 w-32">
          <button
            aria-label={t('domains.finance.editTransaction')}
            onClick={() => { setSwiped(false); setEditOpen(true) }}
            className="p-2 min-w-11 min-h-11 flex items-center justify-center text-accent hover:bg-accent/10 rounded-lg transition-colors"
          >
            <Pencil size={16} />
          </button>
          <button
            aria-label={t('domains.finance.deleteTransaction')}
            onClick={() => { setSwiped(false); setDeleteOpen(true) }}
            className="p-2 min-w-11 min-h-11 flex items-center justify-center text-danger hover:bg-danger/10 rounded-lg transition-colors"
          >
            <Trash2 size={16} />
          </button>
        </div>

        {/* Main row */}
        <div
          onClick={() => { if (!swiped) setEditOpen(true) }}
          onTouchStart={handleTouchStart}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEnd}
          className={clsx(
            'relative flex items-center justify-between p-4 bg-surface transition-transform duration-200 ease-out cursor-pointer hover:bg-surface-2/20 select-none',
            swiped ? '-translate-x-32' : 'translate-x-0'
          )}
        >
          <div className="flex flex-col min-w-0 flex-1 pr-4">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-sm font-medium text-text break-words">{categoryLabel}</span>
              <span className={clsx(
                'text-xs uppercase tracking-wider font-medium px-2 py-0.5 rounded',
                isAdjustment
                  ? 'bg-amber-400/15 text-amber-400'
                  : isIncome
                  ? 'bg-success/15 text-success'
                  : 'bg-surface-2 text-text-muted'
              )}>
                {t(`domains.finance.type${transaction.type[0].toUpperCase()}${transaction.type.slice(1)}`)}
              </span>
            </div>
            {transaction.description && (
              <span className="text-xs text-text-muted truncate mt-0.5">{transaction.description}</span>
            )}
            {/* Date + time */}
            <span className="text-xs text-text-muted mt-1">
              {formatDate(new Date(transaction.date + 'T12:00:00'))}{timeStr ? ` · ${timeStr}` : ''}
            </span>
          </div>

          <div className={clsx(
            'text-base font-display font-medium flex-shrink-0',
            isAdjustment
              ? adjPositive ? 'text-amber-400' : 'text-amber-400'
              : isIncome ? 'text-success' : 'text-text'
          )}>
            {signedAmount}
          </div>
        </div>

        {/* Desktop: hover action buttons (no swipe needed) */}
        <div className="hidden md:flex absolute right-3 top-1/2 -translate-y-1/2 items-center gap-1 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
          <button
            aria-label={t('domains.finance.editTransaction')}
            onClick={() => setEditOpen(true)}
            className="p-2 min-w-11 min-h-11 flex items-center justify-center text-text-muted hover:text-accent hover:bg-accent/10 rounded-lg transition-colors"
          >
            <Pencil size={14} />
          </button>
          <button
            aria-label={t('domains.finance.deleteTransaction')}
            onClick={() => setDeleteOpen(true)}
            className="p-2 min-w-11 min-h-11 flex items-center justify-center text-text-muted hover:text-danger hover:bg-danger/10 rounded-lg transition-colors"
          >
            <Trash2 size={14} />
          </button>
        </div>
      </div>

      {/* Edit modal */}
      <EditTransactionModal
        transaction={transaction}
        open={editOpen}
        onClose={() => setEditOpen(false)}
      />

      {/* Delete confirmation */}
      <Dialog.Root open={deleteOpen} onOpenChange={v => { if (!v) setDeleteOpen(false) }}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-bg/80 backdrop-blur-sm" />
          <Dialog.Content
            className="fixed bottom-0 left-0 right-0 z-50 bg-surface border-t border-border rounded-t-2xl p-5 shadow-2xl sm:inset-auto sm:left-1/2 sm:-translate-x-1/2 sm:top-1/2 sm:-translate-y-1/2 sm:w-full sm:max-w-sm sm:rounded-2xl sm:border"
            style={{ paddingBottom: 'max(1.25rem, env(safe-area-inset-bottom))' }}
          >
            <div className="w-10 h-1 rounded-full bg-border mx-auto mb-5 sm:hidden" />
            <Dialog.Title className="text-base font-medium text-text mb-1">{t('domains.finance.deleteTransactionQ')}</Dialog.Title>
            <Dialog.Description className="text-sm text-text-secondary mb-5">
              <span className="font-medium text-text">{categoryLabel}</span>
              {' · '}{signedAmount}
              {' · '}{formatDate(new Date(transaction.date + 'T12:00:00'))}{timeStr ? ` · ${timeStr}` : ''}
            </Dialog.Description>
            <div className="flex gap-3">
              <button onClick={() => setDeleteOpen(false)}
                className="flex-1 py-3 bg-surface-2 text-text font-medium rounded-xl hover:bg-muted transition-colors">
                {t('common.cancel')}
              </button>
              <button onClick={() => { setDeleteOpen(false); onDelete(transaction.id) }}
                className="flex-[2] py-3 bg-danger/15 text-danger font-medium rounded-xl hover:bg-danger/25 transition-colors">
                {t('common.delete')}
              </button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </>
  )
}
