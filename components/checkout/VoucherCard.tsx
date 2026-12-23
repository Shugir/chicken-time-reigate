'use client'

import { useEffect, useState, type FormEvent } from 'react'
import Link from 'next/link'
import { Check, Loader2, Ticket } from 'lucide-react'
import { formatVoucherCode, parseVoucherCode } from '@/lib/vouchers/code'
import { refusalMessage } from '@/lib/vouchers/refusals'
import { MAX_VOUCHERS_PER_ORDER } from '@/lib/vouchers/session'
import type { VoucherWallet } from '@/lib/vouchers/wallet'
import type { CheckoutState } from './use-checkout-state'
import type { CheckoutVoucher, VoucherProblem } from './use-vouchers'
import { VoucherPicker } from './VoucherPicker'

const action =
  'inline-flex min-h-[44px] items-center rounded-lg border border-zinc-300 px-3 text-xs font-semibold text-brand-dark transition-colors hover:bg-zinc-50 ' +
  'dark:border-white/15 dark:text-white dark:hover:bg-white/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-red'

function focusField(id: string) {
  const field = document.getElementById(id)
  field?.scrollIntoView({ block: 'center' })
  field?.focus({ preventScroll: true })
}

/** The step that would make the voucher work, when there is one. */
function NextStep({ code, problem, s }: { code: string; problem: VoucherProblem; s: CheckoutState }) {
  switch (problem.reason) {
    case 'min_spend':
      return <Link href="/order" className={action}>Add more items</Link>
    case 'wrong_channel':
      if (s.orderMode !== 'both') return null
      return (
        <button type="button" className={action} onClick={() => s.setFulfillmentMode(problem.requires)}>
          Switch to {problem.requires === 'pickup' ? 'Collection' : 'Delivery'}
        </button>
      )
    case 'missing_deal':
    case 'missing_choice': {
      const items = problem.reason === 'missing_choice' ? problem.items : []
      // A long list goes to the page that has them all.
      if (problem.deals.length + items.length > 3) {
        return (
          <>
            {items.length > 0 && <Link href="/order" className={action}>See the menu</Link>}
            {problem.deals.length > 0 && <Link href="/deals" className={action}>See the deals</Link>}
          </>
        )
      }
      return (
        <>
          {problem.deals.map((d) => <Link key={d.id} href={`/deals/${d.id}`} className={action}>View {d.name}</Link>)}
          {items.map((i) => <Link key={i.id} href={`/order/customize/${i.id}`} className={action}>Add {i.name}</Link>)}
        </>
      )
    }
    case 'missing_item':
      return <Link href={`/order/customize/${problem.item.id}`} className={action}>Add {problem.item.name}</Link>
    case 'outside_window':
      return s.scheduleMode === 'asap'
        ? <button type="button" className={action} onClick={() => s.setScheduleMode('scheduled')}>Choose a later time</button>
        : null
    case 'not_stackable':
      if (problem.conflictsWith === 'voucher') {
        return (
          <button type="button" className={action} onClick={() => s.voucher.vouchers.forEach((v) => { if (v.code !== code) s.voucher.remove(v.code) })}>
            Use this one instead
          </button>
        )
      }
      return problem.conflictsWith === 'reward'
        ? <button type="button" className={action} onClick={() => s.handleSelectReward(null)}>Remove reward</button>
        : <button type="button" className={action} onClick={s.removePromo}>Remove promo code</button>
    case 'needs_postcode':
      return <button type="button" className={action} onClick={() => focusField('postcode')}>Enter postcode</button>
    case 'sign_in_required':
      return <Link href="/sign-in?next=/checkout" className={action}>Sign in</Link>
    default:
      return null
  }
}

/** One voucher on the order: what it saves, or why it does not work and what to do about it. */
function VoucherRow({ voucher, checking, s }: { voucher: CheckoutVoucher; checking: boolean; s: CheckoutState }) {
  const { code, source, quote, problem } = voucher
  const saving = s.voucherLines.find((l) => l.code === code)?.discount ?? 0
  return (
    <li>
      <div className={`flex items-center justify-between gap-2 rounded-xl px-3 py-1 text-sm ${
        quote ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400' : 'bg-zinc-100 text-zinc-700 dark:bg-white/[0.05] dark:text-zinc-300'
      }`}>
        <span role="status" className="min-w-0">
          <span className="flex items-center gap-1.5 font-semibold">
            {checking && !problem ? <Loader2 size={13} className="shrink-0 animate-spin" aria-hidden="true" /> : quote && <Check size={13} className="shrink-0" aria-hidden="true" />}
            <span className="min-w-0 break-words">{quote ? `${quote.title} applied` : problem ? 'Not applied' : 'Checking your voucher'}</span>
          </span>
          <span className="block text-xs tabular-nums"><span className="font-mono">{formatVoucherCode(code)}</span>{saving > 0 && ` · saves £${saving.toFixed(2)}`}</span>
        </span>
        <button
          type="button"
          onClick={() => s.voucher.remove(code)}
          aria-label={`Remove voucher ${quote?.title ?? formatVoucherCode(code)}`}
          className="min-h-[44px] shrink-0 rounded px-1 text-xs font-semibold underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-red"
        >
          Remove
        </button>
      </div>
      {problem && (
        <div className="mt-2 space-y-2">
          <p role="alert" data-voucher-error={code} className="text-xs tabular-nums text-amber-800 dark:text-amber-300">{problem.error}</p>
          <div className="flex flex-wrap gap-2 empty:hidden">
            <NextStep code={code} problem={problem} s={s} />
            {problem.reason === 'unavailable' && (
              <button type="button" className={action} onClick={() => s.voucher.apply({ code, source })}>Try again</button>
            )}
          </div>
        </div>
      )}
    </li>
  )
}

export function VoucherCard({ s }: { s: CheckoutState }) {
  const { vouchers, checking, full, apply } = s.voucher
  const [code, setCode] = useState('')
  const [message, setMessage] = useState<string | null>(null)
  const [picking, setPicking] = useState(false)
  const [walletCount, setWalletCount] = useState(0)

  useEffect(() => {
    if (!s.signedIn) return
    fetch('/api/vouchers/my', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((wallet: VoucherWallet | null) => setWalletCount(wallet?.available.length ?? 0))
      .catch(() => {})
  }, [s.signedIn])

  function submit(e: FormEvent) {
    e.preventDefault()
    const parsed = parseVoucherCode(code)
    const already = vouchers.some((v) => v.code === parsed && v.quote)
    setMessage(!parsed ? refusalMessage({ reason: 'invalid_code' }) : already ? 'That voucher is already on this order.' : null)
    if (!parsed || already) return
    apply({ code: parsed, source: 'manual' })
    setCode('')
  }

  return (
    <section aria-labelledby="voucher-heading" className="rounded-2xl border border-zinc-200 bg-white p-4 dark:border-white/10 dark:bg-[#171515]">
      <div className="flex min-h-[24px] items-center justify-between gap-2">
        <h2 id="voucher-heading" className="flex items-center gap-1.5 text-sm font-semibold text-brand-dark dark:text-white">
          <Ticket size={13} aria-hidden="true" />
          Vouchers
        </h2>
        {walletCount > 0 && s.voucherBasket && !full && (
          <button
            type="button"
            onClick={() => setPicking(true)}
            className="-my-2.5 inline-flex min-h-[44px] items-center rounded text-xs font-semibold tabular-nums text-brand-red hover:underline dark:text-red-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-red"
          >
            My Vouchers ({walletCount})
          </button>
        )}
      </div>

      {vouchers.length > 0 && (
        <ul aria-label="Vouchers on this order" className="mt-2.5 space-y-2">
          {vouchers.map((v) => <VoucherRow key={v.code} voucher={v} checking={checking} s={s} />)}
        </ul>
      )}

      {full ? (
        <p className="mt-2.5 text-xs text-zinc-500 dark:text-zinc-400">{refusalMessage({ reason: 'too_many_vouchers' })}</p>
      ) : (
        <form onSubmit={submit} className="mt-2.5 flex gap-2">
          <label htmlFor="voucher-code" className="sr-only">12-digit voucher code</label>
          <input
            id="voucher-code"
            value={code}
            onChange={(e) => { setCode(formatVoucherCode(e.target.value)); setMessage(null) }}
            inputMode="numeric"
            autoComplete="off"
            placeholder="0000-0000-0000"
            aria-invalid={Boolean(message)}
            aria-describedby={message ? 'voucher-error' : undefined}
            className="min-h-[44px] min-w-0 flex-1 rounded-xl border border-zinc-300 bg-zinc-50 px-3.5 font-mono text-sm tracking-wider text-brand-dark placeholder:text-zinc-500 focus:border-brand-red focus:outline-none focus:ring-2 focus:ring-brand-red dark:border-white/10 dark:bg-black/30 dark:text-white"
          />
          <button
            type="submit"
            disabled={!code}
            className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-zinc-300 px-4 text-sm font-semibold text-brand-dark transition-colors hover:bg-zinc-50 disabled:opacity-50 dark:border-white/15 dark:text-white dark:hover:bg-white/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-red"
          >
            Apply
          </button>
        </form>
      )}

      {message && <p id="voucher-error" role="alert" className="mt-2 text-xs text-amber-800 dark:text-amber-300">{message}</p>}
      {vouchers.length > 0 && !full && !message && (
        <p className="mt-2 text-xs text-zinc-500 dark:text-zinc-400">You can add up to {MAX_VOUCHERS_PER_ORDER} vouchers to one order.</p>
      )}

      {vouchers.some((v) => v.quote) && !s.isValidUKPhone(s.customerPhone) && (
        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-amber-800 dark:text-amber-300">Add your UK phone number to use a voucher.</p>
          <button type="button" className={action} onClick={() => focusField('customer-phone')}>Add phone number</button>
        </div>
      )}

      {picking && s.voucherBasket && (
        <VoucherPicker
          basket={JSON.stringify({ ...JSON.parse(s.voucherBasket), vouchers: vouchers.map(({ code }) => ({ code })) })}
          onPick={(picked) => { setMessage(null); apply({ code: picked, source: 'dashboard_click' }) }}
          onClose={() => setPicking(false)}
        />
      )}
    </section>
  )
}
