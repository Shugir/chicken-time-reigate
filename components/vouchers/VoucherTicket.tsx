'use client'

import { useState } from 'react'
import { ArrowRight, Check, Clock, Copy } from 'lucide-react'
import toast from 'react-hot-toast'
import { formatVoucherCode } from '@/lib/vouchers/code'
import { isExpiringSoon, type WalletVoucher } from '@/lib/vouchers/wallet'

export type TicketState = 'available' | 'upcoming' | 'used' | 'expired'

const day = (iso: string) =>
  new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Europe/London' })
const dayAndTime = (iso: string) =>
  new Date(iso).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/London' })

function railColour(voucher: WalletVoucher, state: TicketState, expiring: boolean): string {
  if (state === 'used' || state === 'expired') return 'bg-slate-400 dark:bg-slate-500'
  if (expiring) return 'bg-amber-500'
  return voucher.offerType === 'free_item' ? 'bg-emerald-500' : 'bg-brand-red'
}

function terms(voucher: WalletVoucher): string {
  return [
    voucher.minOrderPence > 0 ? `Min spend £${(voucher.minOrderPence / 100).toFixed(2)}` : 'No minimum spend',
    voucher.limits ?? '',
    voucher.channel === 'pickup' ? 'Collection only' : voucher.channel === 'delivery' ? 'Delivery only' : '',
  ].filter(Boolean).join(' · ')
}

const badge = 'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold tabular-nums'
const plainBadge = `${badge} bg-zinc-100 text-zinc-600 dark:bg-white/[0.07] dark:text-zinc-300`

export function VoucherTicket({
  voucher, state, now, onApply,
}: {
  voucher: WalletVoucher
  state: TicketState
  now: number
  onApply: (voucher: WalletVoucher) => void
}) {
  const [copied, setCopied] = useState(false)
  const expiring = state === 'available' && isExpiringSoon(voucher, now)
  const code = formatVoucherCode(voucher.code)

  async function copy() {
    try {
      await navigator.clipboard.writeText(code)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      toast.error('Could not copy. Press and hold the code to copy it.')
    }
  }

  return (
    <li
      data-state={state}
      className="relative overflow-hidden rounded-2xl border border-zinc-200 bg-white pl-1.5 dark:border-white/10 dark:bg-[#171515]"
    >
      <span aria-hidden="true" className={`absolute inset-y-0 left-0 w-1.5 ${railColour(voucher, state, expiring)}`} />
      <div className={`p-4 ${state === 'upcoming' ? 'opacity-75' : ''}`}>
        <h3 className={`text-lg font-bold leading-tight ${state === 'used' || state === 'expired' ? 'text-zinc-500 dark:text-zinc-400' : 'text-brand-dark dark:text-white'}`}>
          {voucher.title}
        </h3>
        {voucher.subtitle && <p className="mt-0.5 text-sm text-zinc-600 dark:text-zinc-300">{voucher.subtitle}</p>}
        <p className="mt-1 text-xs tabular-nums text-zinc-500 dark:text-zinc-400">{terms(voucher)}</p>

        <div className="mt-3 flex flex-wrap gap-1.5">
          {state === 'upcoming' && <span className={plainBadge}><Clock size={11} aria-hidden="true" />Unlocks {day(voucher.validFrom)}</span>}
          {state === 'used' && <span className={plainBadge}><Check size={11} aria-hidden="true" />Used</span>}
          {state === 'expired' && <span className={plainBadge}>Expired {day(voucher.expiresAt)}</span>}
          {state === 'available' && (
            <>
              <span className={plainBadge}>{voucher.usesRemaining} {voucher.usesRemaining === 1 ? 'use' : 'uses'} left</span>
              {expiring
                ? <span className={`${badge} bg-amber-500/15 text-amber-800 dark:text-amber-300`}><Clock size={11} aria-hidden="true" />Expires {dayAndTime(voucher.expiresAt)}</span>
                : <span className={plainBadge}>Expires {day(voucher.expiresAt)}</span>}
            </>
          )}
        </div>
      </div>

      {(state === 'available' || state === 'upcoming') && (
        <div className={`flex flex-wrap items-center gap-2 border-t border-dashed border-zinc-300 px-4 py-3 dark:border-white/15 ${state === 'upcoming' ? 'opacity-75' : ''}`}>
          <span className="font-mono text-sm font-bold tracking-wide text-brand-dark dark:text-white">{code}</span>
          <button
            type="button"
            onClick={copy}
            aria-label={`Copy code ${code}`}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl px-3 text-xs font-medium text-zinc-600 transition-colors hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-white/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-red"
          >
            {copied ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
            <span aria-live="polite">{copied ? 'Copied' : 'Copy'}</span>
          </button>
          {state === 'available' && (
            <button
              type="button"
              onClick={() => onApply(voucher)}
              className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl bg-brand-red px-4 text-sm font-semibold text-white transition-colors hover:bg-red-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-red focus-visible:ring-offset-2 dark:focus-visible:ring-offset-[#171515]"
            >
              Apply &amp; Order
              <ArrowRight size={14} aria-hidden="true" />
            </button>
          )}
        </div>
      )}
    </li>
  )
}
