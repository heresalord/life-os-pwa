
import { useTransactionsQuery } from '../../hooks/useTransactionsQuery'
import { useUserSettings } from '../../hooks/useUserSettings'
import { useAppStore } from '../../store/useAppStore'
import { useTranslation } from '../../i18n'

export function FinancePanel() {
  const { t, formatCurrency, formatNumber } = useTranslation()
  const { selectedDate } = useAppStore()
  const { data: txns = [] } = useTransactionsQuery(selectedDate)
  const { data: settings } = useUserSettings()

  const expenses    = txns.filter(t => t.type === 'expense'    && t.category !== 'transfer').reduce((s, t) => s + Number(t.amount), 0)
  const income      = txns.filter(t => t.type === 'income'     && t.category !== 'transfer').reduce((s, t) => s + Number(t.amount), 0)
  const adjustments = txns.filter(t => t.type === 'adjustment'                             ).reduce((s, t) => s + Number(t.amount), 0)
  const net         = income - expenses + adjustments
  const currency  = settings?.currency ?? 'USD'

  const fmt = (n: number) => formatNumber(n, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  const categoryLabels: Record<string, string> = {
    food: t('daily.finance.category_food'),
    transport: t('daily.finance.category_transport'),
    housing: t('daily.finance.category_housing'),
    utilities: t('daily.finance.category_utilities'),
    entertainment: t('daily.finance.category_entertainment'),
    shopping: t('daily.finance.category_shopping'),
    health: t('daily.finance.category_health'),
    salary: t('daily.finance.category_salary'),
    freelance: t('daily.finance.category_freelance'),
    investment: t('daily.finance.category_investment'),
    gift: t('daily.finance.category_gift'),
    other: t('daily.finance.category_other'),
    transfer: t('daily.finance.category_transfer'),
  }

  return (
    <div className="bg-surface border border-border rounded-2xl p-4 space-y-3">
      {/* Net */}
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <span className="text-xs text-text-muted">{t('daily.finance.net_today')}</span>
        <span className={`text-xl font-display font-semibold ${net >= 0 ? 'text-success' : 'text-danger'}`}>
          {formatCurrency(net, currency, { signDisplay: 'exceptZero' })}
        </span>
      </div>

      {/* Income / Expense row */}
      <div className="flex gap-4 text-sm">
        <div>
          <p className="text-xs text-text-muted">{t('daily.finance.income')}</p>
          <p className="text-success font-medium">+{fmt(income)}</p>
        </div>
        <div>
          <p className="text-xs text-text-muted">{t('daily.finance.spent')}</p>
          <p className="text-text font-medium">{fmt(expenses)}</p>
        </div>
      </div>

      {/* Recent transactions */}
      {txns.slice(0, 3).map(t => {
        const isIncome     = t.type === 'income'
        const isAdjustment = t.type === 'adjustment'
        const adjAmt       = Number(t.amount)
        const display = isAdjustment
          ? (adjAmt >= 0 ? '+' : '') + fmt(adjAmt)
          : (isIncome ? '+' : '-') + fmt(Math.abs(adjAmt))
        return (
          <div key={t.id} className="flex items-center justify-between text-sm">
            <span className="text-text-secondary capitalize">{categoryLabels[t.category] ?? t.category}</span>
            <span className={isAdjustment ? 'text-amber-400' : isIncome ? 'text-success' : 'text-text'}>
              {display}
            </span>
          </div>
        )
      })}
    </div>
  )
}
