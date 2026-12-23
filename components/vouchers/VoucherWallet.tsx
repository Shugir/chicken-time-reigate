'use client'

import { useCallback, useEffect, useState, type FormEvent } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ArrowLeft, Loader2, Ticket } from 'lucide-react'
import toast from 'react-hot-toast'
import { EmptyState, inputClass, Skeleton, surface } from '@/components/account/ui'
import { formatVoucherCode, parseVoucherCode } from '@/lib/vouchers/code'
import { refusalMessage } from '@/lib/vouchers/refusals'
import { addVoucher, MAX_VOUCHERS_PER_ORDER } from '@/lib/vouchers/session'
import { orderPathFor, type VoucherWallet as Wallet, type WalletVoucher } from '@/lib/vouchers/wallet'
import { VoucherTicket } from './VoucherTicket'

const TABS = [
  { id: 'available', label: 'Available', empty: 'No vouchers ready to use', hint: 'Got a paper voucher? Enter its code above to save it here.' },
  { id: 'used', label: 'Used', empty: 'Nothing used yet', hint: 'Vouchers you have spent are kept here.' },
  { id: 'expired', label: 'Expired', empty: 'Nothing has expired', hint: 'Vouchers that ran out of time are kept here.' },
] as const
type Tab = (typeof TABS)[number]['id']

async function fetchWallet(): Promise<{ wallet: Wallet; now: number } | null> {
  try {
    const res = await fetch('/api/vouchers/my', { cache: 'no-store' })
    return res.ok ? { wallet: (await res.json()) as Wallet, now: Date.now() } : null
  } catch {
    return null
  }
}

function ClaimForm({ onClaimed }: { onClaimed: () => Promise<void> }) {
  const [code, setCode] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function claim(e: FormEvent) {
    e.preventDefault()
    if (!parseVoucherCode(code)) { setError(refusalMessage({ reason: 'invalid_code' })); return }
    setBusy(true)
    setError(null)
    try {
      const res = await fetch('/api/vouchers/claim', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code }),
      })
      const data = await res.json()
      if (!res.ok) { setError(data.error ?? 'Could not claim that voucher. Please try again.'); return }
      setCode('')
      toast.success('Voucher saved to your account.')
      await onClaimed()
    } catch {
      setError('Could not claim that voucher. Please try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={claim} className={`${surface} p-4`}>
      <label htmlFor="claim-code" className="block text-sm font-semibold text-brand-dark dark:text-white">Claim a paper voucher</label>
      <div className="mt-2.5 flex flex-col gap-2 sm:flex-row">
        <input
          id="claim-code"
          value={code}
          onChange={(e) => { setCode(formatVoucherCode(e.target.value)); setError(null) }}
          inputMode="numeric"
          autoComplete="off"
          placeholder="0000-0000-0000"
          aria-invalid={Boolean(error)}
          aria-describedby={error ? 'claim-error' : undefined}
          className={`${inputClass} min-h-[44px] font-mono tracking-wider sm:flex-1`}
        />
        <button
          type="submit"
          disabled={busy || !code}
          className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-brand-red px-5 text-sm font-semibold text-white transition-colors hover:bg-red-700 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-red focus-visible:ring-offset-2 dark:focus-visible:ring-offset-[#171515]"
        >
          {busy && <Loader2 size={14} className="animate-spin" aria-hidden="true" />}
          Claim voucher
        </button>
      </div>
      {error && <p id="claim-error" role="alert" className="mt-2 text-xs text-red-600 dark:text-red-400">{error}</p>}
    </form>
  )
}

export function VoucherWallet() {
  const router = useRouter()
  const [loaded, setLoaded] = useState<{ wallet: Wallet; now: number } | null>(null)
  const [failed, setFailed] = useState(false)
  const [tab, setTab] = useState<Tab>('available')

  const load = useCallback(async () => {
    const next = await fetchWallet()
    if (next) setLoaded(next)
    setFailed(!next)
  }, [])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- async fetch, not a synchronous setState
    void load()
  }, [load])

  function apply(voucher: WalletVoucher) {
    if (!addVoucher({ code: voucher.code, source: 'dashboard_click' })) {
      toast.error(`You already have ${MAX_VOUCHERS_PER_ORDER} vouchers ready. Remove one at checkout to use this one.`)
      return
    }
    toast.success(`${voucher.title} will be applied at checkout.`)
    router.push(orderPathFor(voucher))
  }

  function moveTab(e: React.KeyboardEvent, index: number) {
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
    if (!step) return
    e.preventDefault()
    const next = TABS[(index + step + TABS.length) % TABS.length].id
    setTab(next)
    document.getElementById(`voucher-tab-${next}`)?.focus()
  }

  const wallet = loaded?.wallet
  const current = TABS.find((t) => t.id === tab)!
  const list = wallet?.[tab] ?? []
  const upcoming = tab === 'available' ? wallet?.upcoming ?? [] : []

  return (
    <div className="min-h-[70vh] bg-white text-brand-dark dark:bg-[#0f0d0d] dark:text-white">
      <div className="mx-auto max-w-3xl px-4 py-6 sm:px-6 sm:py-8">
        <Link
          href="/account"
          className="inline-flex min-h-[32px] items-center gap-1.5 rounded text-xs text-zinc-500 transition-colors hover:text-brand-dark dark:text-zinc-400 dark:hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-red"
        >
          <ArrowLeft size={13} aria-hidden="true" />
          My account
        </Link>
        <h1 className="mt-1 text-2xl font-bold tracking-tight sm:text-3xl">My vouchers</h1>

        <dl className={`${surface} mt-5 grid grid-cols-2 divide-x divide-zinc-200 dark:divide-white/10`}>
          {[
            { label: 'Ready to use', value: wallet && String(wallet.available.length) },
            { label: 'Total saved', value: wallet && `£${(wallet.totalSavedPence / 100).toFixed(2)}` },
          ].map(({ label, value }) => (
            <div key={label} className="flex flex-col-reverse p-4">
              <dt className="text-xs text-zinc-500 dark:text-zinc-400">{label}</dt>
              <dd className="text-2xl font-bold tabular-nums">{value ?? (failed ? '—' : <Skeleton className="h-8 w-16" />)}</dd>
            </div>
          ))}
        </dl>

        <div className="mt-3.5">
          <ClaimForm onClaimed={async () => { setTab('available'); await load() }} />
        </div>

        <div role="tablist" aria-label="Vouchers" className="mt-6 grid grid-cols-3 gap-1 rounded-xl bg-zinc-100 p-1 dark:bg-white/[0.05]">
          {TABS.map(({ id, label }, index) => (
            <button
              key={id}
              type="button"
              id={`voucher-tab-${id}`}
              role="tab"
              aria-selected={tab === id}
              aria-controls="voucher-panel"
              tabIndex={tab === id ? 0 : -1}
              onClick={() => setTab(id)}
              onKeyDown={(e) => moveTab(e, index)}
              className={`min-h-[44px] rounded-lg px-1 text-xs font-semibold transition-colors sm:text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-red ${
                tab === id ? 'bg-white text-brand-dark shadow-sm dark:bg-[#2a2626] dark:text-white' : 'text-zinc-600 hover:text-brand-dark dark:text-zinc-400 dark:hover:text-white'
              }`}
            >
              {label} {wallet && <span className="tabular-nums opacity-70">({wallet[id].length})</span>}
            </button>
          ))}
        </div>

        <div id="voucher-panel" role="tabpanel" aria-labelledby={`voucher-tab-${tab}`} className="mt-3.5">
          {!wallet && !failed && <div className="space-y-3"><Skeleton className="h-40" /><Skeleton className="h-40" /></div>}
          {failed && (
            <div role="alert" className={`${surface} ${wallet ? 'mb-3' : ''} p-5 text-center text-sm text-zinc-600 dark:text-zinc-300`}>
              Could not load your vouchers.
              <button type="button" onClick={() => void load()} className="ml-2 min-h-[44px] rounded font-semibold text-brand-red underline dark:text-red-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-red">
                Try again
              </button>
            </div>
          )}
          {loaded && list.length === 0 && upcoming.length === 0 && <EmptyState icon={<Ticket size={20} />} title={current.empty} body={current.hint} />}
          {loaded && list.length > 0 && (
            <ul className="space-y-3">
              {list.map((v) => <VoucherTicket key={v.id} voucher={v} state={tab} now={loaded.now} onApply={apply} />)}
            </ul>
          )}
          {loaded && upcoming.length > 0 && (
            <>
              <h2 className="mb-3 mt-6 text-sm font-semibold">Upcoming</h2>
              <ul className="space-y-3">
                {upcoming.map((v) => <VoucherTicket key={v.id} voucher={v} state="upcoming" now={loaded.now} onApply={apply} />)}
              </ul>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
