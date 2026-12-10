import React, { useId, useState, useEffect } from 'react'
import * as Dialog from '@radix-ui/react-dialog'
import { X } from 'lucide-react'
import { useTransactionMutations } from '../../hooks/useTransactionMutations'
import { useUserSettings } from '../../hooks/useUserSettings'
import { useWallets } from '../../hooks/useFinanceQueries'
import type { Transaction } from '../../types/models'
import { useTranslation, parseLocalizedNumber } from '../../i18n'

const DEFAULT_CATEGORIES = {
  expense: ['food', 'transport', 'housing', 'utilities', 'entertainment', 'shopping', 'health', 'other'],
  income:  ['salary', 'freelance', 'investment', 'gift', 'other'],
}

interface Props {
  transaction: Transaction
  open: boolean
  onClose: () => void
}

export function EditTransactionModal({ transaction, open, onClose }: Props) {
  const { t, formatNumber } = useTranslation()
  const uid = useId()
  const categoryLabel = (id: string) => t(`domains.finance.categories.${id}`, id)
  const { data: settings } = useUserSettings()
  const { data: wallets = [] } = useWallets()
  const expCats = settings?.expense_categories?.length ? settings.expense_categories : DEFAULT_CATEGORIES.expense
  const incCats = settings?.income_categories?.length ? settings.income_categories : DEFAULT_CATEGORIES.income

  const visibleWallets = wallets.filter(w => !w.archived || w.id === transaction.wallet_id)

  const [type, setType]           = useState<'expense' | 'income' | 'adjustment'>(transaction.type as 'expense' | 'income' | 'adjustment')
  const isAdjustment               = type === 'adjustment'
  const [amount, setAmount]       = useState(formatNumber(Number(transaction.amount), { maximumFractionDigits: 2 }))
  const [category, setCategory]   = useState(transaction.category)
  const [description, setDescription] = useState(transaction.description ?? '')
  const [txDate, setTxDate]       = useState(transaction.date)
  const [txTime, setTxTime]       = useState(
    transaction.created_at ? new Date(transaction.created_at).toTimeString().slice(0, 5) : '00:00'
  )
  const [walletId, setWalletId]   = useState<string>(transaction.wallet_id ?? '')

  const { updateTransaction } = useTransactionMutations(transaction.date)

  useEffect(() => {
    if (open) {
      setType(transaction.type as 'expense' | 'income' | 'adjustment')
      setAmount(formatNumber(Number(transaction.amount), { maximumFractionDigits: 2 }))
      setCategory(transaction.category)
      setDescription(transaction.description ?? '')
      setTxDate(transaction.date)
      setTxTime(transaction.created_at ? new Date(transaction.created_at).toTimeString().slice(0, 5) : '00:00')
      setWalletId(transaction.wallet_id ?? '')
    }
  }, [open, transaction, formatNumber])

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    const val = parseLocalizedNumber(amount)
    if (!val || val <= 0) return
    updateTransaction.mutate({
      id: transaction.id,
      updates: {
        amount: val,
        type,
        category,
        description: description.trim() || null,
        date: txDate,
        time: txTime,
        wallet_id: walletId || null,
      },
    })
    onClose()
  }

  return (
    <Dialog.Root open={open} onOpenChange={v => { if (!v) onClose() }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-bg/80 backdrop-blur-sm" />
        <Dialog.Content className="fixed bottom-0 left-0 right-0 z-50 bg-surface border-t border-border rounded-t-2xl p-5 shadow-2xl overflow-y-auto max-h-[90dvh] sm:inset-auto sm:left-1/2 sm:-translate-x-1/2 sm:top-1/2 sm:-translate-y-1/2 sm:w-full sm:max-w-md sm:rounded-2xl sm:border"
          style={{ paddingBottom: 'max(1.25rem, env(safe-area-inset-bottom))' }}>
          <div className="w-10 h-1 rounded-full bg-border mx-auto mb-4 sm:hidden" />
          <div className="flex items-center justify-between mb-5">
            <Dialog.Title className="text-base font-semibold text-text">{t('domains.finance.editTransaction')}</Dialog.Title>
            <button onClick={onClose} aria-label={t('common.close')} className="min-w-11 min-h-11 flex items-center justify-center text-text-muted hover:text-text transition-colors"><X size={18} /></button>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            {/* Type — read-only for adjustments, toggleable otherwise */}
            {isAdjustment ? (
              <div className="flex p-1 bg-surface-2 rounded-lg">
                <div className="flex-1 py-2 text-sm font-medium text-center text-amber-400 bg-amber-400/10 rounded-md">
                  {t('domains.finance.typeAdjustment')}
                </div>
              </div>
            ) : (
            <div className="flex p-1 bg-surface-2 rounded-lg">
              <button type="button" onClick={() => { setType('expense'); setCategory(expCats[0]) }}
                className={`flex-1 py-2 text-sm font-medium rounded-md transition-colors ${type === 'expense' ? 'bg-surface text-text shadow-sm' : 'text-text-muted'}`}>{t('domains.finance.typeExpense')}</button>
              <button type="button" onClick={() => { setType('income'); setCategory(incCats[0]) }}
                className={`flex-1 py-2 text-sm font-medium rounded-md transition-colors ${type === 'income' ? 'bg-success/20 text-success shadow-sm' : 'text-text-muted'}`}>{t('domains.finance.typeIncome')}</button>
            </div>
            )}

            {/* Amount */}
            <div>
              <label htmlFor={`${uid}-amount`} className="block text-xs text-text-muted mb-2 uppercase tracking-wider">{t('domains.finance.amount')}</label>
              <input id={`${uid}-amount`} autoFocus type="text" inputMode="decimal" required aria-label={t('domains.finance.amount')} value={amount} onChange={e => setAmount(e.target.value)}
                className="w-full bg-surface-2 border border-border rounded-xl px-4 py-3 text-text focus:border-accent" />
            </div>

            {/* Date + time */}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor={`${uid}-date`} className="block text-xs text-text-muted mb-2 uppercase tracking-wider">{t('domains.common.date')}</label>
                <input id={`${uid}-date`} type="date" value={txDate} onChange={e => setTxDate(e.target.value)}
                  className="w-full bg-surface-2 border border-border rounded-xl px-4 py-3 text-text focus:border-accent" />
              </div>
              <div>
                <label htmlFor={`${uid}-time`} className="block text-xs text-text-muted mb-2 uppercase tracking-wider">{t('domains.common.time')}</label>
                <input id={`${uid}-time`} type="time" value={txTime} onChange={e => setTxTime(e.target.value)}
                  className="w-full bg-surface-2 border border-border rounded-xl px-4 py-3 text-text focus:border-accent" />
              </div>
            </div>

            {/* Category — hidden for adjustments */}
            {!isAdjustment && (
            <div>
              <label htmlFor={`${uid}-category`} className="block text-xs text-text-muted mb-2 uppercase tracking-wider">{t('domains.finance.category')}</label>
              <select id={`${uid}-category`} value={category} onChange={e => setCategory(e.target.value)}
                className="w-full bg-surface-2 border border-border rounded-xl px-4 py-3 text-text capitalize focus:border-accent appearance-none">
                {(type === 'expense' ? expCats : incCats).map(c => <option key={c} value={c}>{categoryLabel(c)}</option>)}
              </select>
            </div>
            )}

            {/* Wallet / Account */}
            {visibleWallets.length > 0 && (
              <div>
                <label htmlFor={`${uid}-account`} className="block text-xs text-text-muted mb-2 uppercase tracking-wider">{t('domains.finance.account')}</label>
                <select id={`${uid}-account`} value={walletId} onChange={e => setWalletId(e.target.value)}
                  className="w-full bg-surface-2 border border-border rounded-xl px-4 py-3 text-text focus:border-accent appearance-none">
                  <option value="">{t('domains.finance.noAccount')}</option>
                  {visibleWallets.map(w => <option key={w.id} value={w.id}>{w.name}</option>)}
                </select>
              </div>
            )}

            {/* Description */}
            <div>
              <label htmlFor={`${uid}-description`} className="block text-xs text-text-muted mb-2 uppercase tracking-wider">{t('domains.finance.descriptionOptional')}</label>
              <input id={`${uid}-description`} type="text" placeholder={t('domains.finance.descriptionPlaceholder')} value={description} onChange={e => setDescription(e.target.value)}
                className="w-full bg-surface-2 border border-border rounded-xl px-4 py-3 text-text placeholder-text-muted focus:border-accent" />
            </div>

            <button aria-label={updateTransaction.isPending ? t('domains.finance.saving') : t('domains.finance.saveChanges')} type="submit" disabled={!amount || updateTransaction.isPending}
              className={`w-full py-4 text-bg font-medium rounded-xl transition-colors disabled:opacity-50 ${isAdjustment ? 'bg-amber-500 hover:bg-amber-400' : type === 'income' ? 'bg-success hover:bg-success/90' : 'bg-accent hover:bg-accent-dim'}`}>
              {updateTransaction.isPending ? t('domains.finance.saving') : t('domains.finance.saveChanges')}
            </button>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
