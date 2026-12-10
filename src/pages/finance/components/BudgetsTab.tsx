import { useState, useMemo, useId } from 'react'
import { startOfMonth, endOfMonth, startOfYear, endOfYear, format } from 'date-fns'
import { useBudgets } from '../../../hooks/useFinanceQueries'
import { useFinanceMutations } from '../../../hooks/useFinanceMutations'
import { useTransactionsRange } from '../../../hooks/useRangeQueries'
import { useAppStore } from '../../../store/useAppStore'
import { getUserLocalDate } from '../../../lib/dateUtils'
import type { Budget, Transaction } from '../../../types/models'
import { Plus, Target, Trash2, Pencil, X } from 'lucide-react'
import { EmptyState } from '../../../components/EmptyState'
import { useUserSettings } from '../../../hooks/useUserSettings'
import { haptic } from '../../../lib/haptic'
import { SheetSelect } from '../../../components/SheetSelect'
import clsx from 'clsx'
import { useTranslation, parseLocalizedNumber } from '../../../i18n'

const DEFAULT_EXPENSE_CATS = ['food', 'transport', 'housing', 'utilities', 'entertainment', 'shopping', 'health', 'other']

const PERIOD_VALUES = ['daily', 'monthly', 'yearly'] as const

function Sheet({ open, onClose, label, children }: { open: boolean; onClose: () => void; label: string; children: React.ReactNode }) {
  if (!open) return null
  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center animate-in fade-in duration-200">
      <div className="absolute inset-0 bg-bg/80 backdrop-blur-sm" onClick={onClose} />
      <div
        role="dialog" aria-modal="true" aria-label={label}
        onKeyDown={e => { if (e.key === 'Escape') onClose() }}
        className="relative z-10 w-full sm:max-w-md bg-surface border border-border rounded-t-3xl sm:rounded-2xl p-5 shadow-2xl max-h-[90dvh] overflow-y-auto animate-in slide-in-from-bottom-4 sm:zoom-in-95 duration-200"
        style={{ paddingBottom: 'max(1.25rem, env(safe-area-inset-bottom))' }}
      >
        <div className="w-10 h-1 rounded-full bg-border mx-auto mb-4 sm:hidden" />
        {children}
      </div>
    </div>
  )
}

export function BudgetsTab({ currency }: { currency: string }) {
  const { t, locale, formatCurrency, formatNumber, formatPercent } = useTranslation()
  const uid = useId()
  const categoryLabel = (id: string) => t(`domains.finance.categories.${id}`, id)
  const periodLabel = (period: string) => t(`domains.finance.period${period[0].toUpperCase()}${period.slice(1)}`)
  const periodOptions = PERIOD_VALUES.map(v => ({ value: v, label: periodLabel(v) }))
  const { data: budgets = [] } = useBudgets()
  const { addBudget, deleteBudget, updateBudget } = useFinanceMutations()
  const { data: settings } = useUserSettings()
  const expCats = settings?.expense_categories?.length ? settings.expense_categories : DEFAULT_EXPENSE_CATS
  const { timezone } = useAppStore()

  const today = getUserLocalDate(timezone)
  const todayDate = new Date(today + 'T12:00:00')

  const yearFrom = format(startOfYear(todayDate), 'yyyy-MM-dd')
  const { data: allTxns = [] } = useTransactionsRange(yearFrom, today)

  // ── Modal sheet state ──
  const [isAdding, setIsAdding]         = useState(false)
  const [newCategory, setNewCategory]   = useState(expCats[0])
  const [newAmount, setNewAmount]       = useState('')
  const [newPeriod, setNewPeriod]       = useState<Budget['period']>('monthly')
  const [addError, setAddError]         = useState<string | null>(null)

  // ── Edit state ──
  const [editingBudget, setEditingBudget] = useState<Budget | null>(null)
  const [editCategory, setEditCategory]   = useState('')
  const [editAmount, setEditAmount]       = useState('')
  const [editPeriod, setEditPeriod]       = useState<Budget['period']>('monthly')
  const [editError, setEditError]         = useState<string | null>(null)

  const openAdd = () => {
    haptic('light')
    setNewCategory(expCats[0])
    setNewAmount('')
    setNewPeriod('monthly')
    setAddError(null)
    setIsAdding(true)
  }

  const openEdit = (b: Budget) => {
    haptic('light')
    setEditError(null)
    setEditingBudget(b)
    setEditCategory(b.category)
    setEditAmount(formatNumber(Number(b.limit_amount), { maximumFractionDigits: 2 }))
    setEditPeriod(b.period)
  }

  const closeEdit = () => {
    setEditingBudget(null)
    setEditError(null)
  }

  const handleSaveEdit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!editingBudget || !editAmount) return
    const isDuplicate = budgets.some(
      b => b.id !== editingBudget.id && b.category.toLowerCase() === editCategory.toLowerCase() && b.period === editPeriod
    )
    if (isDuplicate) {
      setEditError(t('domains.finance.duplicateBudget', { period: periodLabel(editPeriod).toLocaleLowerCase(locale), category: categoryLabel(editCategory) }))
      return
    }
    setEditError(null)
    haptic('success')
    updateBudget.mutate({
      id: editingBudget.id,
      updates: { category: editCategory, period: editPeriod, limit_amount: parseLocalizedNumber(editAmount) },
    })
    closeEdit()
  }

  const handleAddSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!newCategory || !newAmount) return
    const isDuplicate = budgets.some(
      b => b.category.toLowerCase() === newCategory.toLowerCase() && b.period === newPeriod
    )
    if (isDuplicate) {
      setAddError(t('domains.finance.duplicateBudget', { period: periodLabel(newPeriod).toLocaleLowerCase(locale), category: categoryLabel(newCategory) }))
      return
    }
    setAddError(null)
    haptic('success')
    addBudget.mutate({ category: newCategory, period: newPeriod, limit_amount: parseLocalizedNumber(newAmount), currency })
    setIsAdding(false)
    setNewAmount('')
  }

  const getRangeForPeriod = (period: Budget['period']) => {
    if (period === 'daily')   return { from: today, to: today }
    if (period === 'monthly') return { from: format(startOfMonth(todayDate), 'yyyy-MM-dd'), to: format(endOfMonth(todayDate), 'yyyy-MM-dd') }
    return { from: format(startOfYear(todayDate), 'yyyy-MM-dd'), to: format(endOfYear(todayDate), 'yyyy-MM-dd') }
  }

  const spentByBudget = useMemo(() => {
    const result: Record<string, number> = {}
    for (const b of budgets) {
      const { from, to } = getRangeForPeriod(b.period)
      result[b.id] = (allTxns as Transaction[])
        .filter(t => t.type === 'expense' && t.category === b.category && t.date >= from && t.date <= to)
        .reduce((s, t) => s + Number(t.amount), 0)
    }
    return result
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [budgets, allTxns, today])

  return (
    <div className="space-y-4 animate-in fade-in slide-in-from-bottom-2 duration-300">
      <div className="flex justify-between items-center">
        <div>
          <h2 className="text-base font-bold text-text">{t('domains.finance.budgetsTitle')}</h2>
          <p className="text-xs text-text-secondary mt-0.5">{t('domains.finance.budgetsSubtitle')}</p>
        </div>
        <button aria-label={t('domains.finance.newBudget')}
          onClick={openAdd}
          className="flex items-center gap-1.5 text-xs font-semibold bg-accent/10 border border-accent/20 text-accent px-3 py-2 rounded-xl hover:bg-accent/20 transition-all active:scale-95 shadow-xs cursor-pointer"
        >
          <Plus size={15} /> {t('domains.finance.newBudget')}
        </button>
      </div>

      {budgets.length === 0 ? (
        <EmptyState icon={<Target size={40} />} title={t('domains.finance.noBudgets')} message={t('domains.finance.noBudgetsHint')} />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {budgets.map((b: Budget) => {
            const spent = spentByBudget[b.id] ?? 0
            const pct   = Math.min((spent / b.limit_amount) * 100, 100)
            const over  = spent > b.limit_amount

            return (
              <div
                key={b.id}
                className={clsx(
                  'bg-surface border rounded-2xl p-4 group relative shadow-xs transition-all',
                  over ? 'border-danger/30 bg-danger/[0.02]' : 'border-border/80 hover:border-border'
                )}
              >
                {/* Action buttons */}
                <div className="absolute top-3 right-3 flex items-center gap-1 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                  <button
                    onClick={() => openEdit(b)}
                    className="p-1.5 text-text-muted hover:text-text rounded-lg hover:bg-surface-2 transition-colors active:scale-90"
                    aria-label={t('domains.finance.editBudget')}
                  >
                    <Pencil size={13} />
                  </button>
                  <button
                    onClick={() => {
                      haptic('medium')
                      deleteBudget.mutate(b.id)
                    }}
                    className="p-1.5 text-text-muted hover:text-danger rounded-lg hover:bg-danger/10 transition-colors active:scale-90"
                    aria-label={t('domains.finance.deleteBudget')}
                  >
                    <Trash2 size={13} />
                  </button>
                </div>

                <div className="flex justify-between items-start mb-3 pr-14">
                  <div>
                    <h3 className="font-semibold text-text text-sm break-words">{categoryLabel(b.category)}</h3>
                    <span className="inline-block mt-1 px-2 py-0.5 rounded-full bg-surface-2 text-text-muted text-xs font-bold uppercase tracking-wider">
                      {periodLabel(b.period)}
                    </span>
                  </div>
                  <div className="text-right">
                    <p className={clsx('font-bold text-sm tabular-nums', over ? 'text-danger' : 'text-text')}>
                      {formatCurrency(spent, b.currency || currency)} <span className="text-text-muted font-normal text-xs">/ {formatCurrency(Number(b.limit_amount), b.currency || currency)}</span>
                    </p>
                  </div>
                </div>

                {/* iOS rounded progress track */}
                <div role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct)}
                  aria-label={t('domains.finance.budgetProgress', { category: categoryLabel(b.category), spent: formatCurrency(spent, b.currency || currency), limit: formatCurrency(Number(b.limit_amount), b.currency || currency) })}
                  className="h-2.5 bg-surface-2 rounded-full overflow-hidden p-0.5 mb-2">
                  <div
                    className={clsx(
                      'h-full rounded-full transition-all duration-500',
                      pct >= 95 ? 'bg-danger' : pct >= 75 ? 'bg-amber-400' : 'bg-success'
                    )}
                    style={{ width: `${pct}%` }}
                  />
                </div>
                <div className="flex justify-between text-xs text-text-muted font-medium">
                  <span>{t('domains.finance.percentUsed', { percent: formatPercent(pct / 100) })}</span>
                  <span className={clsx(over && 'text-danger font-semibold')}>
                    {over
                      ? t('domains.finance.overBy', { amount: formatCurrency(spent - Number(b.limit_amount), b.currency || currency) })
                      : t('domains.finance.remaining', { amount: formatCurrency(Number(b.limit_amount) - spent, b.currency || currency) })
                    }
                  </span>
                </div>
              </div>
            )
          })}
        </div>
      )}

      {/* ── Add Budget Bottom Sheet ── */}
      <Sheet open={isAdding} onClose={() => { setIsAdding(false); setAddError(null) }} label={t('domains.finance.newBudget')}>
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-base font-bold text-text">{t('domains.finance.newBudget')}</h3>
          <button
            onClick={() => { haptic('light'); setIsAdding(false) }}
            aria-label={t('common.close')}
            className="w-11 h-11 flex items-center justify-center rounded-lg hover:bg-surface-2 text-text-muted hover:text-text transition-colors active:scale-90"
          >
            <X size={16} />
          </button>
        </div>

        <form onSubmit={handleAddSubmit} className="space-y-4">
          <div>
            <span className="block text-xs font-bold text-text-muted mb-1.5 uppercase tracking-wider">{t('domains.finance.category')}</span>
            <SheetSelect
              label={t('domains.finance.category')}
              value={newCategory}
              onChange={setNewCategory}
              capitalize
              options={expCats.map(c => ({ value: c, label: categoryLabel(c) }))}
            />
          </div>

          <div>
            <label htmlFor={`${uid}-new-limit`} className="block text-xs font-bold text-text-muted mb-1.5 uppercase tracking-wider">{t('domains.finance.limitWithCurrency', { currency })}</label>
            <input
              id={`${uid}-new-limit`}
              type="text"
              inputMode="decimal"
              required
              placeholder={formatNumber(0, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              value={newAmount}
              onChange={e => setNewAmount(e.target.value)}
              className="w-full bg-surface-2 border border-border rounded-xl px-4 py-2.5 text-sm text-text focus:border-accent"
            />
          </div>

          <div>
            <span className="block text-xs font-bold text-text-muted mb-1.5 uppercase tracking-wider">{t('domains.finance.period')}</span>
            <SheetSelect
              label={t('domains.finance.period')}
              value={newPeriod}
              onChange={v => setNewPeriod(v as Budget['period'])}
              options={periodOptions}
            />
          </div>

          {addError && <p role="alert" className="text-xs text-danger font-medium">{addError}</p>}

          <div className="flex gap-2 pt-2">
            <button
              type="button"
              onClick={() => { haptic('light'); setIsAdding(false) }}
              className="flex-1 py-3 text-xs font-semibold text-text-secondary hover:text-text bg-surface-2 rounded-xl transition-colors active:scale-95 cursor-pointer"
            >
              {t('common.cancel')}
            </button>
            <button aria-label={addBudget.isPending ? t('domains.finance.saving') : t('domains.finance.createBudget')}
              type="submit"
              disabled={!newAmount || addBudget.isPending}
              className="flex-1 py-3 text-xs font-semibold bg-accent text-bg rounded-xl hover:bg-accent-dim transition-all active:scale-95 shadow-xs disabled:opacity-50 cursor-pointer"
            >
              {addBudget.isPending ? t('domains.finance.saving') : t('domains.finance.createBudget')}
            </button>
          </div>
        </form>
      </Sheet>

      {/* ── Edit Budget Bottom Sheet ── */}
      <Sheet open={!!editingBudget} onClose={closeEdit} label={t('domains.finance.editBudget')}>
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-base font-bold text-text">{t('domains.finance.editBudget')}</h3>
          <button
            onClick={() => { haptic('light'); closeEdit() }}
            aria-label={t('common.close')}
            className="w-11 h-11 flex items-center justify-center rounded-lg hover:bg-surface-2 text-text-muted hover:text-text transition-colors active:scale-90"
          >
            <X size={16} />
          </button>
        </div>

        <form onSubmit={handleSaveEdit} className="space-y-4">
          <div>
            <span className="block text-xs font-bold text-text-muted mb-1.5 uppercase tracking-wider">{t('domains.finance.category')}</span>
            <SheetSelect
              label={t('domains.finance.category')}
              value={editCategory}
              onChange={setEditCategory}
              capitalize
              options={expCats.map(c => ({ value: c, label: categoryLabel(c) }))}
            />
          </div>

          <div>
            <label htmlFor={`${uid}-edit-limit`} className="block text-xs font-bold text-text-muted mb-1.5 uppercase tracking-wider">{t('domains.finance.limitWithCurrency', { currency })}</label>
            <input
              id={`${uid}-edit-limit`}
              autoFocus
              type="text"
              inputMode="decimal"
              required
              placeholder={formatNumber(0, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              value={editAmount}
              onChange={e => setEditAmount(e.target.value)}
              className="w-full bg-surface-2 border border-border rounded-xl px-4 py-2.5 text-sm text-text focus:border-accent"
            />
          </div>

          <div>
            <span className="block text-xs font-bold text-text-muted mb-1.5 uppercase tracking-wider">{t('domains.finance.period')}</span>
            <SheetSelect
              label={t('domains.finance.period')}
              value={editPeriod}
              onChange={v => setEditPeriod(v as Budget['period'])}
              options={periodOptions}
            />
          </div>

          {editError && <p role="alert" className="text-xs text-danger font-medium">{editError}</p>}

          <div className="flex gap-2 pt-2">
            <button
              type="button"
              onClick={() => { haptic('light'); closeEdit() }}
              className="flex-1 py-3 text-xs font-semibold text-text-secondary hover:text-text bg-surface-2 rounded-xl transition-colors active:scale-95 cursor-pointer"
            >
              {t('common.cancel')}
            </button>
            <button aria-label={updateBudget.isPending ? t('domains.finance.saving') : t('domains.finance.saveChanges')}
              type="submit"
              disabled={!editAmount || updateBudget.isPending}
              className="flex-1 py-3 text-xs font-semibold bg-accent text-bg rounded-xl hover:bg-accent-dim transition-all active:scale-95 shadow-xs disabled:opacity-50 cursor-pointer"
            >
              {updateBudget.isPending ? t('domains.finance.saving') : t('domains.finance.saveChanges')}
            </button>
          </div>
        </form>
      </Sheet>
    </div>
  )
}
