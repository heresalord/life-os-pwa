import React, { useState, useId } from 'react'
import { useWallets } from '../../../hooks/useFinanceQueries'
import { useFinanceMutations } from '../../../hooks/useFinanceMutations'
import { useTransactionMutations } from '../../../hooks/useTransactionMutations'
import { useAppStore } from '../../../store/useAppStore'
import { getUserLocalDate } from '../../../lib/dateUtils'
import type { Wallet } from '../../../types/models'
import {
  Plus, ArrowLeftRight,
  Landmark, CreditCard, Wallet as WalletIcon, PiggyBank,
  Archive, RotateCcw
} from 'lucide-react'
import { haptic } from '../../../lib/haptic'
import clsx from 'clsx'
import * as Dialog from '@radix-ui/react-dialog'
import { useTranslation, parseLocalizedNumber, intlLocale } from '../../../i18n'

// ── Constants ─────────────────────────────────────────────────────────────────

type SheetMode = 'add_account' | 'transfer' | 'edit_account' | null

const WALLET_COLORS = [
  '#4ade80', '#60a5fa', '#f59e0b', '#f87171',
  '#a78bfa', '#fb923c', '#34d399', '#e879f9',
]

const WALLET_TYPES = [
  { value: 'bank'    as const, icon: Landmark  },
  { value: 'cash'    as const, icon: WalletIcon },
  { value: 'credit'  as const, icon: CreditCard },
  { value: 'savings' as const, icon: PiggyBank  },
]

// ── Currency list ─────────────────────────────────────────────────────────────
const COMMON_CURRENCIES = [
  { code: 'USD', symbol: '$' },
  { code: 'EUR', symbol: '€' },
  { code: 'GBP', symbol: '£' },
  { code: 'XOF', symbol: 'CFA' },
  { code: 'XAF', symbol: 'CFA' },
  { code: 'CAD', symbol: '$' },
  { code: 'CHF', symbol: 'Fr' },
  { code: 'JPY', symbol: '¥' },
  { code: 'CNY', symbol: '¥' },
  { code: 'INR', symbol: '₹' },
  { code: 'MAD', symbol: 'د.م' },
  { code: 'NGN', symbol: '₦' },
  { code: 'GHS', symbol: '₵' },
  { code: 'KES', symbol: 'KSh' },
  { code: 'ZAR', symbol: 'R' },
  { code: 'BRL', symbol: 'R$' },
  { code: 'MXN', symbol: '$' },
  { code: 'AUD', symbol: '$' },
  { code: 'SGD', symbol: '$' },
  { code: 'AED', symbol: 'د.إ' },
]

// ── Add Account Sheet ────────────────────────────────────────────────────────
function AddAccountSheet({ currency: defaultCurrency, onClose }: { currency: string; onClose: () => void }) {
  const { t, locale, formatNumber } = useTranslation()
  const uid = useId()
  const currencyName = (code: string) => {
    try { return new Intl.DisplayNames([intlLocale(locale)], { type: 'currency' }).of(code) ?? code } catch { return code }
  }
  const { addWallet } = useFinanceMutations()
  const [name, setName]         = useState('')
  const [balance, setBalance]   = useState('0')
  const [type, setType]         = useState<'bank' | 'cash' | 'credit' | 'savings'>('bank')
  const [color, setColor]       = useState(WALLET_COLORS[0])
  const [walletCurrency, setWalletCurrency] = useState(defaultCurrency)

  const handleAdd = () => {
    if (!name.trim()) return
    addWallet.mutate({ name: name.trim(), type, balance: parseLocalizedNumber(balance) || 0, currency: walletCurrency, color })
    onClose()
  }

  return (
    <div className="space-y-4">
      <h3 className="font-semibold text-text text-base">{t('domains.finance.newAccount')}</h3>
      <input type="text" placeholder={t('domains.finance.accountName')} aria-label={t('domains.finance.accountName')} value={name} onChange={e => setName(e.target.value)}
        className="w-full bg-surface-2 border border-border rounded-xl px-4 py-3 text-text focus:border-accent outline-none" />
      <div>
        <span id={`${uid}-type`} className="block text-xs text-text-muted mb-2 uppercase tracking-wider">{t('domains.common.type')}</span>
        <div role="group" aria-labelledby={`${uid}-type`} className="grid grid-cols-4 gap-2">
          {WALLET_TYPES.map(wt => {
            const Icon = wt.icon
            return (
              <button key={wt.value} type="button" aria-pressed={type === wt.value} onClick={() => setType(wt.value)}
                className={clsx('flex flex-col items-center gap-1 py-2 px-2 rounded-xl border text-xs font-medium transition-all min-h-11 break-words',
                  type === wt.value ? 'bg-accent/10 border-accent text-accent' : 'border-border text-text-muted hover:text-text')}>
                <Icon size={18} />{t(`domains.finance.walletTypes.${wt.value}`)}
              </button>
            )
          })}
        </div>
      </div>
      {/* Currency selector */}
      <div>
        <label htmlFor={`${uid}-currency`} className="block text-xs text-text-muted mb-2 uppercase tracking-wider">{t('finance.currency')}</label>
        <select
          id={`${uid}-currency`}
          value={walletCurrency}
          onChange={e => setWalletCurrency(e.target.value)}
          className="w-full bg-surface-2 border border-border rounded-xl px-4 py-3 text-text focus:border-accent outline-none appearance-none cursor-pointer text-sm"
        >
          {COMMON_CURRENCIES.map(c => (
            <option key={c.code} value={c.code}>{c.code} — {currencyName(c.code)}</option>
          ))}
        </select>
      </div>
      <div>
        <label htmlFor={`${uid}-opening-balance`} className="block text-xs text-text-muted mb-2 uppercase tracking-wider">{t('domains.finance.openingBalance', { currency: walletCurrency })}</label>
        <input id={`${uid}-opening-balance`} type="text" inputMode="decimal" placeholder={formatNumber(0, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} value={balance} onChange={e => setBalance(e.target.value)}
          className="w-full bg-surface-2 border border-border rounded-xl px-4 py-3 text-text focus:border-accent outline-none" />
      </div>
      <div>
        <span id={`${uid}-color`} className="block text-xs text-text-muted mb-2 uppercase tracking-wider">{t('domains.common.color')}</span>
        <div role="group" aria-labelledby={`${uid}-color`} className="flex gap-2">
          {WALLET_COLORS.map((c, i) => (
            <button key={c} type="button" onClick={() => setColor(c)}
              aria-label={t('domains.common.colorOption', { n: i + 1 })} aria-pressed={color === c}
              className={clsx('w-11 h-11 rounded-full transition-transform', color === c ? 'scale-110 ring-2 ring-offset-2 ring-offset-surface ring-white/30' : 'hover:scale-105')}
              style={{ backgroundColor: c }} />
          ))}
        </div>
      </div>
      <div className="flex gap-3 pt-2">
        <button onClick={onClose} className="flex-1 py-3 bg-surface-2 text-text font-medium rounded-xl hover:bg-muted transition-colors">{t('common.cancel')}</button>
        <button aria-label={addWallet.isPending ? t('domains.finance.adding') : t('domains.finance.addAccount')} onClick={handleAdd} disabled={!name.trim() || addWallet.isPending}
          className="flex-[2] py-3 bg-accent text-bg font-medium rounded-xl hover:bg-accent-dim transition-colors disabled:opacity-50">
          {addWallet.isPending ? t('domains.finance.adding') : t('domains.finance.addAccount')}
        </button>
      </div>
    </div>
  )
}

// ── Edit Account Sheet ────────────────────────────────────────────────────────
function EditAccountSheet({
  wallet,
  currency,
  onClose,
}: {
  wallet: Wallet
  currency: string
  onClose: () => void
}) {
  const { t, formatNumber } = useTranslation()
  const uid = useId()
  const { timezone } = useAppStore()
  const today = getUserLocalDate(timezone)
  const { updateWallet } = useFinanceMutations()
  const { addTransaction } = useTransactionMutations(today)
  const [name, setName]     = useState(wallet.name)
  const [balance, setBalance] = useState(formatNumber(Number(wallet.balance), { maximumFractionDigits: 2 }))
  const [type, setType]     = useState<'bank' | 'cash' | 'credit' | 'savings'>(wallet.type)
  const [color, setColor]   = useState(wallet.color || WALLET_COLORS[0])

  const handleSave = () => {
    if (!name.trim()) return

    const newBalanceVal = parseLocalizedNumber(balance) || 0
    const oldBalanceVal = Number(wallet.balance)
    const diff = newBalanceVal - oldBalanceVal

    // 1. Update basic wallet info
    updateWallet.mutate({
      id: wallet.id,
      updates: { name: name.trim(), type, color },
    })

    // 2. If the balance has changed, record an adjustment transaction
    if (diff !== 0) {
      addTransaction.mutate({
        amount: diff, // signed: positive = balance added, negative = balance reduced
        type: 'adjustment',
        category: 'adjustment',
        description: t('domains.finance.balanceAdjustmentFor', { name }),
        date: today,
        wallet_id: wallet.id,
      })
    }

    onClose()
  }

  return (
    <div className="space-y-4">
      <h3 className="font-semibold text-text text-base">{t('domains.finance.editAccount')}</h3>
      <input type="text" placeholder={t('domains.finance.accountName')} aria-label={t('domains.finance.accountName')} value={name} onChange={e => setName(e.target.value)}
        className="w-full bg-surface-2 border border-border rounded-xl px-4 py-3 text-text focus:border-accent outline-none" />
      <div>
        <span id={`${uid}-type`} className="block text-xs text-text-muted mb-2 uppercase tracking-wider">{t('domains.common.type')}</span>
        <div role="group" aria-labelledby={`${uid}-type`} className="grid grid-cols-4 gap-2">
          {WALLET_TYPES.map(wt => {
            const Icon = wt.icon
            return (
              <button key={wt.value} type="button" aria-pressed={type === wt.value} onClick={() => setType(wt.value)}
                className={clsx('flex flex-col items-center gap-1 py-2 px-2 rounded-xl border text-xs font-medium transition-all min-h-11 break-words',
                  type === wt.value ? 'bg-accent/10 border-accent text-accent' : 'border-border text-text-muted hover:text-text')}>
                <Icon size={18} />{t(`domains.finance.walletTypes.${wt.value}`)}
              </button>
            )
          })}
        </div>
      </div>
      <div>
        <label htmlFor={`${uid}-balance`} className="block text-xs text-text-muted mb-2 uppercase tracking-wider">{t('domains.finance.balanceWithCurrency', { currency: wallet.currency || currency })}</label>
        <input id={`${uid}-balance`} type="text" inputMode="decimal" value={balance} onChange={e => setBalance(e.target.value)}
          className="w-full bg-surface-2 border border-border rounded-xl px-4 py-3 text-text focus:border-accent outline-none" />
        <p className="text-xs text-text-muted mt-1 leading-normal">
          {t('domains.finance.balanceAdjustmentNote')}
        </p>
      </div>
      <div>
        <span id={`${uid}-color`} className="block text-xs text-text-muted mb-2 uppercase tracking-wider">{t('domains.common.color')}</span>
        <div role="group" aria-labelledby={`${uid}-color`} className="flex gap-2">
          {WALLET_COLORS.map((c, i) => (
            <button key={c} type="button" onClick={() => setColor(c)}
              aria-label={t('domains.common.colorOption', { n: i + 1 })} aria-pressed={color === c}
              className={clsx('w-11 h-11 rounded-full transition-transform', color === c ? 'scale-110 ring-2 ring-offset-2 ring-offset-surface ring-white/30' : 'hover:scale-105')}
              style={{ backgroundColor: c }} />
          ))}
        </div>
      </div>
      <div className="flex gap-3 pt-2">
        <button onClick={onClose} className="flex-1 py-3 bg-surface-2 text-text font-medium rounded-xl hover:bg-muted transition-colors">{t('common.cancel')}</button>
        <button aria-label={updateWallet.isPending ? t('domains.finance.saving') : t('domains.finance.saveChanges')} onClick={handleSave} disabled={!name.trim() || updateWallet.isPending}
          className="flex-[2] py-3 bg-accent text-bg font-medium rounded-xl hover:bg-accent-dim transition-colors disabled:opacity-50">
          {updateWallet.isPending ? t('domains.finance.saving') : t('domains.finance.saveChanges')}
        </button>
      </div>
    </div>
  )
}

// ── Transfer Sheet ────────────────────────────────────────────────────────────
function TransferSheet({ wallets, currency, onClose }: { wallets: Wallet[]; currency: string; onClose: () => void }) {
  const { t, formatNumber } = useTranslation()
  const uid = useId()
  const { timezone } = useAppStore()
  const today = getUserLocalDate(timezone)
  const { addTransfer } = useTransactionMutations(today)
  const [fromId, setFromId] = useState(wallets[0]?.id ?? '')
  const [toId, setToId]     = useState(wallets[1]?.id ?? wallets[0]?.id ?? '')
  const [amount, setAmount] = useState('')

  const handleTransfer = () => {
    const val = parseLocalizedNumber(amount)
    if (!val || val <= 0 || fromId === toId) return

    const toWallet   = wallets.find(w => w.id === toId)

    // Atomic, idempotent transfer (both legs + balance deltas in one tx)
    addTransfer.mutate({ amount: val, from_wallet_id: fromId, to_wallet_id: toId, date: today, description: t('domains.finance.transferTo', { name: toWallet?.name ?? '' }) })

    onClose()
  }

  if (wallets.length < 2) {
    return (
      <div className="text-center py-6">
        <p className="text-sm text-text-muted">{t('domains.finance.transferNeedTwo')}</p>
        <button aria-label={t('common.close')} onClick={onClose} className="mt-4 px-6 py-2 bg-surface-2 text-text rounded-xl text-sm">{t('common.close')}</button>
      </div>
    )
  }

  return (
    <div className="space-y-4">
      <h3 className="font-semibold text-text text-base flex items-center gap-2"><ArrowLeftRight size={18} /> {t('domains.finance.transfer')}</h3>
      <div className="grid grid-cols-[1fr_auto_1fr] gap-2 items-center">
        <div>
          <label htmlFor={`${uid}-from`} className="block text-xs text-text-muted mb-2 uppercase tracking-wider">{t('finance.from')}</label>
          <select id={`${uid}-from`} value={fromId} onChange={e => {
            const newFrom = e.target.value
            setFromId(newFrom)
            // If the new From would match To, pick the first other wallet
            if (newFrom === toId) {
              const fallback = wallets.find(w => w.id !== newFrom)
              setToId(fallback?.id ?? '')
            }
          }}
            className="w-full bg-surface-2 border border-border rounded-xl px-3 py-3 text-sm text-text focus:border-accent outline-none appearance-none">
            {wallets.map(w => <option key={w.id} value={w.id}>{w.name} ({w.currency || currency})</option>)}
          </select>
        </div>
        <ArrowLeftRight size={16} className="text-text-muted mt-5 flex-shrink-0" />
        <div>
          <label htmlFor={`${uid}-to`} className="block text-xs text-text-muted mb-2 uppercase tracking-wider">{t('finance.to')}</label>
          <select id={`${uid}-to`} value={toId} onChange={e => setToId(e.target.value)}
            className="w-full bg-surface-2 border border-border rounded-xl px-3 py-3 text-sm text-text focus:border-accent outline-none appearance-none">
            {wallets.filter(w => w.id !== fromId).map(w => <option key={w.id} value={w.id}>{w.name} ({w.currency || currency})</option>)}
          </select>
        </div>
      </div>
      <div>
        <label htmlFor={`${uid}-amount`} className="block text-xs text-text-muted mb-2 uppercase tracking-wider">{t('domains.finance.amount')}</label>
        <input id={`${uid}-amount`} autoFocus type="text" inputMode="decimal" placeholder={formatNumber(0, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} value={amount} onChange={e => setAmount(e.target.value)}
          onKeyDown={e => e.key === 'Enter' && handleTransfer()}
          className="w-full bg-surface-2 border border-border rounded-xl px-4 py-3 text-text text-lg focus:border-accent outline-none" />
      </div>
      <div className="flex gap-3 pt-2">
        <button aria-label={t('common.cancel')} onClick={onClose} className="flex-1 py-3 bg-surface-2 text-text font-medium rounded-xl">{t('common.cancel')}</button>
        <button aria-label={t('domains.finance.transfer')} onClick={handleTransfer} disabled={!amount || fromId === toId}
          className="flex-[2] py-3 bg-accent text-bg font-medium rounded-xl hover:bg-accent-dim transition-colors disabled:opacity-50">
          {t('domains.finance.transfer')}
        </button>
      </div>
    </div>
  )
}

// ── Bottom Sheet Wrapper ─────────────────────────────────────────────────────
function Sheet({ open, onClose, label, children }: { open: boolean; onClose: () => void; label: string; children: React.ReactNode }) {
  if (!open) return null
  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center">
      <div className="absolute inset-0 bg-bg/80 backdrop-blur-sm" onClick={onClose} />
      <div role="dialog" aria-modal="true" aria-label={label}
        onKeyDown={e => { if (e.key === 'Escape') onClose() }}
        className="relative z-10 w-full sm:max-w-md bg-surface border border-border rounded-t-2xl sm:rounded-2xl p-5 shadow-2xl max-h-[90dvh] overflow-y-auto"
        style={{ paddingBottom: 'max(1.25rem, env(safe-area-inset-bottom))' }}>
        <div className="w-10 h-1 rounded-full bg-border mx-auto mb-4 sm:hidden" />
        {children}
      </div>
    </div>
  )
}

// ── Main AccountsTab ──────────────────────────────────────────────────────────

export function AccountsTab({ currency }: { currency: string }) {
  const { t, formatCurrency, formatNumber } = useTranslation()
  const { data: wallets = [] } = useWallets()
  const { updateWallet } = useFinanceMutations()
  const [sheet, setSheet] = useState<SheetMode>(null)
  const [editingWallet, setEditingWallet] = useState<Wallet | null>(null)
  const [archivingWallet, setArchivingWallet] = useState<Wallet | null>(null)
  const [unarchivingWallet, setUnarchivingWallet] = useState<Wallet | null>(null)

  const activeWallets = wallets.filter(w => !w.archived)
  const archivedWallets = wallets.filter(w => w.archived)

  const liquidAccounts  = activeWallets.filter(w => w.type === 'bank' || w.type === 'cash')
  const savingsAccounts = activeWallets.filter(w => w.type === 'savings')
  const debtAccounts    = activeWallets.filter(w => w.type === 'credit')

  // For net worth, we sum numerically (amounts in their own currency — no FX conversion)
  const liquidBalance  = liquidAccounts.reduce((s: number, w: Wallet) => s + Number(w.balance), 0)
  const savingsBalance = savingsAccounts.reduce((s: number, w: Wallet) => s + Number(w.balance), 0)
  const debtBalance    = debtAccounts.reduce((s: number, w: Wallet) => s + Number(w.balance), 0)
  const netWorth = liquidBalance + savingsBalance - debtBalance

  // Detect mixed currencies
  const uniqueCurrencies = [...new Set(activeWallets.map(w => w.currency || currency).filter(Boolean))]
  const hasMixedCurrencies = uniqueCurrencies.length > 1
  const primaryCurrency = uniqueCurrencies[0] || currency

  const renderWalletList = (list: Wallet[], emptyMsg: string) => {
    if (list.length === 0) {
      return <p className="text-xs text-text-muted text-center py-4 bg-surface border border-border rounded-2xl">{emptyMsg}</p>
    }
    return (
      <div className="grid grid-cols-2 gap-3">
        {list.map((w: Wallet) => {
          const TypeIcon = WALLET_TYPES.find(t => t.value === w.type)?.icon ?? WalletIcon
          const walletCurrency = w.currency || currency
          const balance = Number(w.balance)
          // Compact format for large numbers so they fit in the card
          const formattedBalance = Math.abs(balance) >= 10_000
            ? formatNumber(balance, { notation: 'compact', maximumFractionDigits: 1 })
            : formatNumber(balance, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
          return (
            <div
              key={w.id}
              role="button"
              tabIndex={0}
              aria-label={t('domains.finance.editAccountNamed', { name: w.name })}
              onKeyDown={e => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault()
                  haptic('light')
                  setEditingWallet(w)
                  setSheet('edit_account')
                }
              }}
              onClick={() => {
                haptic('light')
                setEditingWallet(w)
                setSheet('edit_account')
              }}
              className="relative p-4 rounded-[20px] border border-border/80 overflow-hidden shadow-xs group transition-all duration-300 hover:scale-[1.02] active:scale-[0.98] cursor-pointer select-none aspect-[1.5/1] flex flex-col justify-between"
              style={{ background: `linear-gradient(135deg, ${w.color ?? '#6366f1'}22, ${w.color ?? '#6366f1'}08)` }}
            >
              <div className="flex justify-between items-start w-full">
                <TypeIcon size={16} className="mb-2" style={{ color: w.color ?? 'var(--color-accent)' }} />
                <button
                  onClick={(e) => {
                    e.stopPropagation()
                    haptic('light')
                    setArchivingWallet(w)
                  }}
                  title={t('domains.finance.archiveAccount')}
                  aria-label={t('domains.finance.archiveAccount')}
                  className="p-2 min-w-11 min-h-11 flex items-center justify-center text-text-muted hover:text-accent opacity-100 sm:opacity-0 sm:group-hover:opacity-100 focus-visible:opacity-100 transition-all rounded-lg hover:bg-accent/10 active:scale-90"
                >
                  <Archive size={13} />
                </button>
              </div>
              <div className="flex-1 min-w-0 flex flex-col justify-end">
                <p className="text-xs text-text-muted uppercase tracking-wider mb-0.5 font-bold">{walletCurrency}</p>
                <p className="text-xs text-text-muted mb-0.5 truncate font-medium">{w.name}</p>
                <p className="font-display text-xl font-bold text-text leading-tight truncate">
                  {formattedBalance}
                </p>
              </div>
            </div>
          )
        })}
      </div>
    )
  }

  return (
    <div className="space-y-6">
      {/* Unified Net balance summary */}
      <div className="bg-surface border border-border rounded-2xl p-5 shadow-xs">
        <p className="text-xs font-bold text-text-muted uppercase tracking-wider mb-1">{t('domains.finance.totalNetBalance')}</p>
        <div className="flex items-baseline gap-2">
          <p className={clsx('text-3xl sm:text-4xl font-display font-bold tracking-tight', netWorth >= 0 ? 'text-text' : 'text-danger')}>
            {formatCurrency(netWorth, primaryCurrency)}
          </p>
        </div>
        {hasMixedCurrencies && (
          <p className="text-xs text-text-muted mt-1.5 flex items-center gap-1 font-medium">
            <span className="w-1.5 h-1.5 rounded-full bg-warning inline-block" />
            {t('domains.finance.mixedCurrencies', { count: uniqueCurrencies.length, currencies: uniqueCurrencies.join(', ') })}
          </p>
        )}
        <div className="grid grid-cols-3 gap-2 mt-4 pt-3 border-t border-border/60 text-xs">
          <div>
            <p className="text-text-muted text-xs uppercase tracking-wider font-bold">{t('domains.finance.liquid')}</p>
            <p className="font-bold text-text mt-0.5 break-words">{formatCurrency(liquidBalance, primaryCurrency)}</p>
          </div>
          <div>
            <p className="text-text-muted text-xs uppercase tracking-wider font-bold">{t('domains.finance.savings')}</p>
            <p className="font-bold text-success mt-0.5 break-words">+{formatCurrency(savingsBalance, primaryCurrency)}</p>
          </div>
          <div>
            <p className="text-text-muted text-xs uppercase tracking-wider font-bold">{t('domains.finance.liabilities')}</p>
            <p className="font-bold text-warning mt-0.5 break-words">-{formatCurrency(debtBalance, primaryCurrency)}</p>
          </div>
        </div>
      </div>

      {/* Action buttons */}
      <div className="flex gap-2">
        <button
          onClick={() => {
            haptic('light')
            setSheet('add_account')
          }}
          className="flex-1 flex items-center justify-center gap-2 py-2.5 bg-surface border border-border rounded-xl text-xs sm:text-sm font-semibold text-text-secondary hover:text-text hover:bg-surface-2 transition-all active:scale-95 shadow-xs cursor-pointer"
        >
          <Plus size={16} /> {t('domains.finance.newAccount')}
        </button>
        <button
          onClick={() => {
            haptic('light')
            setSheet('transfer')
          }}
          disabled={wallets.length < 2}
          className="flex-1 flex items-center justify-center gap-2 py-2.5 bg-surface border border-border rounded-xl text-xs sm:text-sm font-semibold text-text-secondary hover:text-text hover:bg-surface-2 transition-all active:scale-95 shadow-xs disabled:opacity-40 cursor-pointer"
        >
          <ArrowLeftRight size={16} /> {t('domains.finance.transferFunds')}
        </button>
      </div>

      {/* ── Category: Liquid Accounts ── */}
      <section className="space-y-3">
        <h2 className="text-xs font-bold text-text-muted uppercase tracking-wider">{t('domains.finance.cashBankAccounts')}</h2>
        {renderWalletList(liquidAccounts, t('domains.finance.noLiquid'))}
      </section>

      {/* ── Category: Savings Accounts ── */}
      <section className="space-y-3">
        <h2 className="text-xs font-bold text-text-muted uppercase tracking-wider">{t('domains.finance.savingsAccounts')}</h2>
        {renderWalletList(savingsAccounts, t('domains.finance.noSavings'))}
      </section>

      {/* ── Category: Debt Accounts ── */}
      <section className="space-y-3">
        <h2 className="text-xs font-bold text-text-muted uppercase tracking-wider">{t('domains.finance.debtAccounts')}</h2>
        {renderWalletList(debtAccounts, t('domains.finance.noDebt'))}
      </section>

      {/* ── Category: Archived Accounts ── */}
      {archivedWallets.length > 0 && (
        <section className="space-y-3 pt-2">
          <h2 className="text-xs font-bold text-text-muted uppercase tracking-wider">{t('domains.finance.archivedAccounts')}</h2>
          <div className="space-y-2">
            {archivedWallets.map((w: Wallet) => {
              const TypeIcon = WALLET_TYPES.find(t => t.value === w.type)?.icon ?? WalletIcon
              return (
                <div
                  key={w.id}
                  className="flex items-center gap-3 p-4 bg-surface/50 border border-border/65 rounded-2xl group transition-all opacity-75 select-none"
                >
                  <div
                    className="w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0"
                    style={{ backgroundColor: (w.color || '#4ade80') + '10' }}
                  >
                    <TypeIcon size={18} style={{ color: w.color || '#4ade80' }} className="grayscale opacity-60" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="font-semibold text-text-secondary truncate text-sm line-through decoration-text-muted">{w.name}</p>
                    <p className="text-xs text-text-muted">{t('domains.finance.archivedType', { type: w.type === 'credit' ? t('domains.finance.debtCredit') : t(`domains.finance.walletTypes.${w.type}`) })}</p>
                  </div>
                  <div className="text-right flex-shrink-0 pr-2">
                    <p className="font-bold text-sm text-text-muted tabular-nums">
                      {w.type === 'credit' ? '-' : ''}{formatNumber(Number(w.balance), { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </p>
                    <p className="text-xs text-text-muted font-medium">{w.currency || currency}</p>
                  </div>
                  <button
                    onClick={() => {
                      haptic('light')
                      setUnarchivingWallet(w)
                    }}
                    title={t('domains.finance.restoreAccount')}
                    aria-label={t('domains.finance.restoreAccount')}
                    className="p-2 min-w-11 min-h-11 flex items-center justify-center text-text-muted hover:text-accent rounded-lg hover:bg-accent/10 transition-colors active:scale-90"
                  >
                    <RotateCcw size={14} />
                  </button>
                </div>
              )
            })}
          </div>
        </section>
      )}

      {/* ── Sheets ── */}
      <Sheet open={sheet === 'add_account'} onClose={() => setSheet(null)} label={t('domains.finance.newAccount')}>
        <AddAccountSheet currency={currency} onClose={() => setSheet(null)} />
      </Sheet>
      <Sheet open={sheet === 'transfer'} onClose={() => setSheet(null)} label={t('domains.finance.transfer')}>
        <TransferSheet wallets={activeWallets} currency={currency} onClose={() => setSheet(null)} />
      </Sheet>
      <Sheet open={sheet === 'edit_account' && editingWallet !== null} onClose={() => { setSheet(null); setEditingWallet(null) }} label={t('domains.finance.editAccount')}>
        {editingWallet && (
          <EditAccountSheet
            wallet={editingWallet}
            currency={currency}
            onClose={() => { setSheet(null); setEditingWallet(null) }}
          />
        )}
      </Sheet>

      {/* Archive Confirmation Sheet */}
      <Dialog.Root open={archivingWallet !== null} onOpenChange={v => { if (!v) setArchivingWallet(null) }}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-bg/80 backdrop-blur-sm" />
          <Dialog.Content
            className="fixed bottom-0 left-0 right-0 z-50 bg-surface border-t border-border rounded-t-2xl p-5 shadow-2xl sm:inset-auto sm:left-1/2 sm:-translate-x-1/2 sm:top-1/2 sm:-translate-y-1/2 sm:w-full sm:max-w-sm sm:rounded-2xl sm:border"
            style={{ paddingBottom: 'max(1.25rem, env(safe-area-inset-bottom))' }}
          >
            <div className="w-10 h-1 rounded-full bg-border mx-auto mb-5 sm:hidden" />
            <Dialog.Title className="text-base font-medium text-text mb-1">{t('domains.finance.archiveAccountQ')}</Dialog.Title>
            {archivingWallet && (
              <Dialog.Description className="text-sm text-text-secondary mb-5">
                {t('domains.finance.archiveAccountBody', { name: archivingWallet.name })}
              </Dialog.Description>
            )}
            <div className="flex gap-3">
              <button onClick={() => setArchivingWallet(null)}
                className="flex-1 py-3 bg-surface-2 text-text font-medium rounded-xl hover:bg-muted transition-colors">
                {t('common.cancel')}
              </button>
              <button
                onClick={() => {
                  if (archivingWallet) {
                    updateWallet.mutate({ id: archivingWallet.id, updates: { archived: true } })
                    setArchivingWallet(null)
                  }
                }}
                className="flex-[2] py-3 bg-accent/15 text-accent font-medium rounded-xl hover:bg-accent/25 transition-colors"
              >
                {t('common.archive')}
              </button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      {/* Unarchive Confirmation Sheet */}
      <Dialog.Root open={unarchivingWallet !== null} onOpenChange={v => { if (!v) setUnarchivingWallet(null) }}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-bg/80 backdrop-blur-sm" />
          <Dialog.Content
            className="fixed bottom-0 left-0 right-0 z-50 bg-surface border-t border-border rounded-t-2xl p-5 shadow-2xl sm:inset-auto sm:left-1/2 sm:-translate-x-1/2 sm:top-1/2 sm:-translate-y-1/2 sm:w-full sm:max-w-sm sm:rounded-2xl sm:border"
            style={{ paddingBottom: 'max(1.25rem, env(safe-area-inset-bottom))' }}
          >
            <div className="w-10 h-1 rounded-full bg-border mx-auto mb-5 sm:hidden" />
            <Dialog.Title className="text-base font-medium text-text mb-1">{t('domains.finance.restoreAccountQ')}</Dialog.Title>
            {unarchivingWallet && (
              <Dialog.Description className="text-sm text-text-secondary mb-5">
                {t('domains.finance.restoreAccountBody', { name: unarchivingWallet.name })}
              </Dialog.Description>
            )}
            <div className="flex gap-3">
              <button onClick={() => setUnarchivingWallet(null)}
                className="flex-1 py-3 bg-surface-2 text-text font-medium rounded-xl hover:bg-muted transition-colors">
                {t('common.cancel')}
              </button>
              <button
                onClick={() => {
                  if (unarchivingWallet) {
                    updateWallet.mutate({ id: unarchivingWallet.id, updates: { archived: false } })
                    setUnarchivingWallet(null)
                  }
                }}
                className="flex-[2] py-3 bg-accent text-bg font-medium rounded-xl hover:bg-accent-dim transition-colors"
              >
                {t('common.restore')}
              </button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  )
}
