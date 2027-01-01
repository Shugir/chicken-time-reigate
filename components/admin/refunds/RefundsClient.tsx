'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import toast from 'react-hot-toast'
import { AlertTriangle, Loader2, Minus, Plus, Printer, Search, Undo2, X } from 'lucide-react'
import { AdminPrinterSetup } from '@/components/ops/EpsonPrinter'
import { RefundReceiptModal } from './RefundReceipt'
import { getPrinterWidth } from '@/lib/ops/printer-setting'
import { inputClass, StatusBadge } from '@/components/admin/settings/settings-ui'
import {
  NOTE_MAX, REFUND_REASONS, itemRefundPence, orderRef, quoteRefund, refundBadge, summarise,
  type PastRefund, type RefundType,
} from '@/lib/refunds/refund-math'

type RefundRow = PastRefund & { id: string; reason: string; note: string | null; issued_by_email: string | null; stripe_refund_id: string | null; created_at: string }
interface Order {
  id: string
  created_at: string
  status: string
  order_type: string | null
  customer_name: string | null
  customer_email: string | null
  customer_phone: string | null
  delivery_address: string | null
  delivery_postcode: string | null
  total_amount: number | string
  delivery_fee: number | string | null
  discount_applied: number | string | null
  refunded_amount: number | string | null
  refund_status: string | null
  order_items: { id: string; item_name: string | null; quantity: number; unit_price: number | string; extras?: { name: string }[] | null }[]
  refunds: RefundRow[]
}
interface HistoryRow {
  id: string
  order_id: string
  amount_pence: number
  refund_type: RefundType
  status: string
  reason: string
  note: string | null
  issued_by_email: string | null
  stripe_refund_id: string | null
  error: string | null
  created_at: string
  refunded_since_pence?: number
  orders: { short_ref: string | null; customer_name: string | null; customer_email: string | null } | null
}

type Filter = 'today' | 'week' | 'partial' | 'all' | 'history' | 'failed'
const FILTERS: { id: Filter; label: string }[] = [
  { id: 'today', label: "Today's paid orders" },
  { id: 'week', label: 'Last 7 days' },
  { id: 'partial', label: 'Partially refunded' },
  { id: 'all', label: 'All' },
  { id: 'history', label: 'Refund history' },
  { id: 'failed', label: 'Failed refunds' },
]
/** These two list refunds. The others list orders. */
const listsRefunds = (f: Filter) => f === 'history' || f === 'failed'
const MODES: { id: RefundType; label: string }[] = [
  { id: 'full', label: 'Full refund' },
  { id: 'items', label: 'By items' },
  { id: 'delivery', label: 'Delivery fee' },
  { id: 'custom', label: 'Custom amount' },
]

const gbp = (pence: number) => `£${(pence / 100).toFixed(2)}`
const when = (iso: string) => new Date(iso).toLocaleString('en-GB', { timeZone: 'Europe/London', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })
const newKey = () => crypto.randomUUID()
type StripeState = { status: string; receivedPence: number; refundablePence: number } | null

export function RefundsClient({ initialSearch = '', showFailed = false }: { initialSearch?: string; showFailed?: boolean }) {
  const [filter, setFilter] = useState<Filter>(showFailed ? 'failed' : 'today')
  const [q, setQ] = useState(initialSearch)
  const [orders, setOrders] = useState<Order[]>([])
  const [history, setHistory] = useState<HistoryRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [openOrder, setOpenOrder] = useState<Order | null>(null)
  const [hasMore, setHasMore] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const reqSeq = useRef(0)
  const loadedOnce = useRef(false)

  function load(nextFilter = filter, nextQ = q, offset = 0) {
    const seq = ++reqSeq.current
    if (offset > 0) setLoadingMore(true)
    else setLoading(true)
    const url = listsRefunds(nextFilter)
      ? `/api/admin/refunds?view=${nextFilter}`
      : `/api/admin/refunds?${new URLSearchParams({ q: nextQ, offset: String(offset), ...(nextQ ? {} : { filter: nextFilter }) })}`
    fetch(url)
      .then(async (r) => {
        const body = await r.json()
        if (!r.ok) throw new Error(body.error ?? 'Could not load refunds')
        return body
      })
      .then((body) => {
        if (seq !== reqSeq.current) return
        if (listsRefunds(nextFilter)) setHistory(body.refunds)
        else {
          setOrders((prev) => (offset > 0 ? [...prev, ...body.orders] : body.orders))
          setHasMore(!!body.hasMore)
        }
        setError(null)
      })
      .catch((e: Error) => { if (seq === reqSeq.current) setError(e.message) })
      .finally(() => { if (seq === reqSeq.current) { setLoading(false); setLoadingMore(false) } })
  }

  // Instant search, debounced so each keystroke does not hit the API. Also the first load.
  useEffect(() => {
    if (listsRefunds(filter) && loadedOnce.current) return
    const t = setTimeout(() => { loadedOnce.current = true; load(filter, q.trim()) }, 250)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q])

  function pickFilter(f: Filter) {
    setFilter(f)
    setQ('')
    load(f, '')
  }

  /** Shows the order, ready to refund again. Changing the search loads it. */
  function refundAgain(ref: string) {
    setFilter('week')
    setLoading(true)
    setQ(ref)
  }

  return (
    <div className="px-4 sm:px-8 py-6 space-y-5 max-w-6xl">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="font-heading text-2xl font-black flex items-center gap-2"><Undo2 className="w-6 h-6 text-brand-red" aria-hidden="true" />Refunds</h1>
          <p className="text-sm text-zinc-400 mt-1">Find a paid order, then refund all or part of it straight to the customer&apos;s card.</p>
        </div>
        <AdminPrinterSetup />
      </header>

      <div className="space-y-3">
        <label className="relative block">
          <span className="sr-only">Search orders</span>
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-500" aria-hidden="true" />
          <input
            type="search"
            value={q}
            onChange={(e) => { setQ(e.target.value); if (listsRefunds(filter)) setFilter('week') }}
            placeholder="Order ref (#E470A1), name, email or phone"
            className={`${inputClass} pl-10`}
          />
        </label>
        <div className="flex flex-wrap gap-2" role="tablist" aria-label="Order filters">
          {FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              role="tab"
              aria-selected={filter === f.id && (listsRefunds(f.id) || !q)}
              onClick={() => pickFilter(f.id)}
              className={`min-h-11 rounded-lg px-3.5 text-sm font-semibold border transition-colors ${
                filter === f.id && (listsRefunds(f.id) || !q) ? 'bg-brand-red border-brand-red text-white' : 'border-white/10 text-zinc-300 hover:bg-white/5'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {error && <p role="alert" className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">{error}</p>}

      {loading ? (
        <div className="space-y-2" aria-busy="true">{[0, 1, 2].map((i) => <div key={i} className="h-16 rounded-xl bg-white/5 animate-pulse" />)}</div>
      ) : listsRefunds(filter) && !q ? (
        <HistoryList
          rows={history}
          failed={filter === 'failed' ? { onRefund: refundAgain, onSettled: () => load('failed', '') } : undefined}
        />
      ) : orders.length === 0 ? (
        <p className="rounded-xl border border-white/8 px-4 py-10 text-center text-sm text-zinc-400">
          {q ? `No paid orders match “${q}”.` : 'No paid orders here yet.'}
        </p>
      ) : (
        <ul className="space-y-2">
          {orders.map((o) => {
            const badge = refundBadge(o)
            return (
              <li key={o.id}>
                <button
                  type="button"
                  onClick={() => setOpenOrder(o)}
                  className="w-full min-h-16 text-left rounded-xl border border-white/8 bg-[#171515] hover:border-white/20 px-4 py-3 flex flex-wrap items-center gap-x-4 gap-y-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-red"
                >
                  <span className="font-mono font-black tracking-wider">{orderRef(o.id)}</span>
                  <span className="min-w-0 flex-1 truncate text-sm text-zinc-300">{o.customer_name || o.customer_email || '—'}</span>
                  <span className="text-xs text-zinc-500 tabular-nums">{when(o.created_at)}</span>
                  {o.status === 'cancelled' && <StatusBadge tone="neutral">Cancelled</StatusBadge>}
                  {badge && <StatusBadge tone={o.refund_status === 'full' ? 'bad' : 'warn'}>{badge}</StatusBadge>}
                  <span className="font-bold tabular-nums">£{Number(o.total_amount).toFixed(2)}</span>
                </button>
              </li>
            )
          })}
        </ul>
      )}

      {!loading && hasMore && !(listsRefunds(filter) && !q) && (
        <button type="button" onClick={() => load(filter, q.trim(), orders.length)} disabled={loadingMore}
          className="w-full min-h-11 rounded-lg border border-white/10 text-sm font-semibold text-zinc-300 hover:bg-white/5 inline-flex items-center justify-center gap-2">
          {loadingMore && <Loader2 className="w-4 h-4 animate-spin" />}Load more orders
        </button>
      )}

      {openOrder && (
        <RefundPanel
          key={openOrder.id}
          initial={openOrder}
          onClose={() => setOpenOrder(null)}
          onRefunded={() => load(filter, q.trim())}
        />
      )}
    </div>
  )
}

function HistoryList({ rows, failed }: { rows: HistoryRow[]; failed?: { onRefund: (ref: string) => void; onSettled: () => void } }) {
  const [printId, setPrintId] = useState<string | null>(null)
  const [settling, setSettling] = useState<string | null>(null)

  async function settle(r: HistoryRow) {
    if (!window.confirm(`Mark ${gbp(r.amount_pence)} on order ${orderRef(r.order_id)} as repaid? Only do this once the customer has their money. This does not send any.`)) return
    setSettling(r.id)
    try {
      const res = await fetch('/api/admin/refunds', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: r.id }) })
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? 'Could not save that. Try again.')
      toast.success('Marked as repaid')
      failed?.onSettled()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not save that. Try again.')
    } finally {
      setSettling(null)
    }
  }

  if (failed && rows.length === 0) return <p className="rounded-xl border border-white/8 px-4 py-10 text-center text-sm text-zinc-400">No failed refunds. Every customer has been repaid.</p>
  if (rows.length === 0) return <p className="rounded-xl border border-white/8 px-4 py-10 text-center text-sm text-zinc-400">No refunds issued yet.</p>
  return (
    <div className="rounded-xl border border-white/8 overflow-hidden">
      {failed && (
        <p className="border-b border-white/8 bg-red-500/[0.07] px-4 py-3 text-sm text-red-100">
          Stripe could not return this money, so these customers have not been repaid. Refund the order again or repay them another way, then mark it as repaid.
        </p>
      )}
      {printId && <RefundReceiptModal refundId={printId} autoPrint onClose={() => setPrintId(null)} />}
      <table className="w-full text-sm">
        <thead className="hidden md:table-header-group bg-white/[0.03] text-left text-xs uppercase tracking-wide text-zinc-500">
          <tr>
            <th className="px-4 py-3 font-semibold">Date</th><th className="px-3 py-3 font-semibold">Order</th>
            <th className="px-3 py-3 font-semibold">Customer</th><th className="px-3 py-3 font-semibold">Staff</th>
            <th className="px-3 py-3 font-semibold">Reason</th><th className="px-3 py-3 font-semibold text-right">Amount</th>
            <th className="px-4 py-3 font-semibold">Stripe</th>
            <th className="px-4 py-3"><span className="sr-only">Print</span></th>
          </tr>
        </thead>
        <tbody className="divide-y divide-white/8">
          {rows.map((r) => (
            <tr key={r.id} className="grid grid-cols-2 gap-x-3 gap-y-1 px-4 py-3 md:table-row md:p-0">
              <td className="text-xs text-zinc-400 tabular-nums md:px-4 md:py-3">{when(r.created_at)}</td>
              <td className="text-right md:text-left font-mono font-bold md:px-3 md:py-3">{orderRef(r.order_id)}</td>
              <td className="truncate text-zinc-300 md:px-3 md:py-3 md:max-w-[160px]">{r.orders?.customer_name || r.orders?.customer_email || '—'}</td>
              <td className="text-right md:text-left truncate text-xs text-zinc-400 md:px-3 md:py-3 md:max-w-[160px]">{r.issued_by_email ?? '—'}</td>
              <td className="text-zinc-300 md:px-3 md:py-3" title={r.note ?? undefined}>{r.reason}{r.note && <span className="block text-xs text-zinc-500 truncate max-w-[220px]">{r.note}</span>}</td>
              <td className="text-right font-bold tabular-nums md:px-3 md:py-3">
                {gbp(r.amount_pence)}
                {r.status !== 'succeeded' && <span className={`block text-[11px] font-semibold ${r.status === 'failed' ? 'text-red-400' : 'text-amber-300'}`}>{r.status}</span>}
                {!!r.refunded_since_pence && <span className="block text-[11px] font-semibold text-amber-300">{gbp(r.refunded_since_pence)} refunded since</span>}
              </td>
              <td className={`font-mono text-[11px] text-zinc-500 self-center md:px-4 md:py-3 ${failed && r.error ? 'break-words' : 'break-all'}`}>{(failed ? r.error : r.stripe_refund_id) ?? r.stripe_refund_id ?? r.error ?? '—'}</td>
              <td className={`text-right md:pr-4 md:py-2 ${failed ? 'col-span-2' : ''}`}>
                {failed && (
                  <span className="inline-flex flex-wrap justify-end gap-2">
                    <button type="button" onClick={() => failed.onRefund(r.orders?.short_ref ?? orderRef(r.order_id))}
                      className="min-h-11 px-3 rounded-lg bg-brand-red text-xs font-semibold text-white hover:opacity-90">
                      Refund again
                    </button>
                    <button type="button" onClick={() => void settle(r)} disabled={settling === r.id}
                      className="min-h-11 px-3 rounded-lg border border-white/12 text-xs font-semibold text-zinc-200 hover:bg-white/5 disabled:opacity-50">
                      Mark as repaid
                    </button>
                  </span>
                )}
                {r.status === 'succeeded' && (
                  <button
                    type="button"
                    onClick={() => setPrintId(r.id)}
                    aria-label={`Print refund receipt for ${orderRef(r.order_id)}`}
                    className="min-h-11 px-3 rounded-lg border border-white/12 text-xs font-semibold text-zinc-200 hover:bg-white/5 inline-flex items-center gap-1.5"
                  >
                    <Printer className="w-3.5 h-3.5" /> Print
                  </button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function RefundPanel({ initial, onClose, onRefunded }: { initial: Order; onClose: () => void; onRefunded: () => void }) {
  const [order, setOrder] = useState(initial)
  const [stripe, setStripe] = useState<StripeState | undefined>(undefined) // undefined = still checking
  const [mode, setMode] = useState<RefundType>('full')
  const [qty, setQty] = useState<Record<string, number>>({})
  const [custom, setCustom] = useState('')
  const [reason, setReason] = useState('')
  const [note, setNote] = useState('')
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // The refund just issued: drives the "print the receipt?" prompt.
  const [issued, setIssued] = useState<{ id: string; amountPence: number } | null>(null)
  // One key per refund attempt: a retry after a timeout reuses it, so Stripe never refunds twice.
  const keyRef = useRef(newKey())

  // Fresh order + Stripe's own refundable balance. Runs on open and after every refund, so
  // "Already refunded", "Remaining" and per-item quantities update without a reload.
  function refresh() {
    fetch(`/api/admin/refunds?id=${encodeURIComponent(initial.id)}`)
      .then(async (r) => {
        const body = await r.json()
        if (!r.ok) throw new Error(body.error ?? 'Could not refresh the order')
        setOrder(body.order)
        setStripe(body.stripe ?? null)
      })
      .catch((e: Error) => { setStripe(null); setError(e.message) })
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(refresh, [])

  const stripeLeft = stripe ? stripe.refundablePence : null
  const notCaptured = !!stripe && stripe.status !== 'succeeded'
  const s = useMemo(() => summarise(order, order.refunds ?? [], stripeLeft), [order, stripeLeft])
  const items = Object.entries(qty).filter(([, n]) => n > 0).map(([order_item_id, quantity]) => ({ order_item_id, quantity }))
  const customPence = /^\d+(\.\d{1,2})?$/.test(custom.trim()) ? Math.round(Number(custom) * 100) : NaN
  const request = { type: mode, items, amount_pence: customPence }
  const quote = quoteRefund(order, order.refunds ?? [], request, stripeLeft)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !busy) onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [busy, onClose])

  function change<T>(set: (v: T) => void) {
    return (v: T) => { set(v); setError(null); keyRef.current = newKey() }
  }

  async function submit() {
    setBusy(true)
    setError(null)
    try {
      const res = await fetch('/api/admin/refunds', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ order_id: order.id, ...request, reason, note, idempotency_key: keyRef.current }),
      })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) {
        // A failed attempt with a definite answer gets a fresh key; an unconfirmed one keeps it.
        if (!body.retry) keyRef.current = newKey()
        throw new Error(body.error ?? 'Refund failed')
      }
      toast.success(`Refunded ${quote.ok ? gbp(quote.amountPence) : ''} on ${orderRef(order.id)}`)
      if (body.refund?.id) setIssued({ id: body.refund.id, amountPence: Number(body.refund.amount_pence) })
      setConfirming(false)
      setQty({})
      setCustom('')
      setNote('')
      setMode('full')
      keyRef.current = newKey()
      refresh()
      onRefunded()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Refund failed')
      setConfirming(false)
    } finally {
      setBusy(false)
    }
  }

  const canSubmit = quote.ok && !!reason && !busy && !notCaptured && stripe !== undefined
  const discounted = s.paidRatio < 1

  return (
    <div className="fixed inset-0 z-50" role="dialog" aria-modal="true" aria-labelledby="refund-title">
      <button type="button" aria-label="Close" className="absolute inset-0 bg-black/60" onClick={() => !busy && onClose()} />
      <div className="absolute inset-0 sm:left-auto sm:w-[480px] bg-[#0f0d0d] sm:border-l border-white/10 flex flex-col">
        <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-white/10">
          <div className="min-w-0">
            <h2 id="refund-title" className="font-heading text-lg font-black">Refund {orderRef(order.id)}</h2>
            <p className="text-xs text-zinc-500 tabular-nums">{when(order.created_at)} · <span className="capitalize">{order.status}</span> · {order.order_type === 'pickup' ? 'Collection' : 'Delivery'}</p>
          </div>
          <button type="button" onClick={onClose} disabled={busy} className="min-h-11 min-w-11 grid place-items-center rounded-lg hover:bg-white/5" aria-label="Close refund panel">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5">
          <section className="text-sm space-y-0.5">
            <p className="font-semibold">{order.customer_name || '—'}</p>
            {order.customer_email && <p className="text-zinc-400 break-all">{order.customer_email}</p>}
            {order.customer_phone && <p className="text-zinc-400">{order.customer_phone}</p>}
            {order.delivery_address && <p className="text-zinc-500 text-xs">{order.delivery_address}{order.delivery_postcode ? `, ${order.delivery_postcode}` : ''}</p>}
          </section>

          <section className="rounded-xl border border-white/8 divide-y divide-white/8 text-sm">
            {order.order_items.map((it) => {
              const left = it.quantity - (s.itemsRefunded[it.id] ?? 0)
              const n = qty[it.id] ?? 0
              return (
                <div key={it.id} className="flex items-center gap-3 px-3 py-2.5">
                  <div className="min-w-0 flex-1">
                    <p className="truncate">{it.quantity} × {it.item_name ?? 'Item'}</p>
                    {(it.extras?.length ?? 0) > 0 && <p className="text-xs text-zinc-500 truncate">{it.extras!.map((e) => e.name).join(', ')}</p>}
                    {left < it.quantity && <p className="text-xs text-amber-300">{it.quantity - left} refunded</p>}
                  </div>
                  {mode === 'items' && left > 0 ? (
                    <div className="flex items-center gap-1" aria-label={`Quantity of ${it.item_name ?? 'item'} to refund`}>
                      <button type="button" aria-label="Fewer" disabled={n === 0} onClick={() => change(setQty)({ ...qty, [it.id]: n - 1 })} className="min-h-11 min-w-11 grid place-items-center rounded-lg border border-white/10 disabled:opacity-30"><Minus className="w-4 h-4" /></button>
                      <span className="w-6 text-center font-bold tabular-nums" aria-live="polite">{n}</span>
                      <button type="button" aria-label="More" disabled={n >= left} onClick={() => change(setQty)({ ...qty, [it.id]: n + 1 })} className="min-h-11 min-w-11 grid place-items-center rounded-lg border border-white/10 disabled:opacity-30"><Plus className="w-4 h-4" /></button>
                    </div>
                  ) : null}
                  <span className="tabular-nums text-right shrink-0">
                    {mode === 'items' && n > 0 ? (
                      <span className="block font-semibold text-white">{gbp(itemRefundPence(it, n, s.paidRatio))}</span>
                    ) : (
                      <span className="block text-zinc-300">{gbp(itemRefundPence(it, 1, s.paidRatio))}{discounted && <span className="text-[11px] text-zinc-500"> refundable</span>} ea</span>
                    )}
                    {discounted && <span className="block text-[11px] text-zinc-500">list £{Number(it.unit_price).toFixed(2)}</span>}
                  </span>
                </div>
              )
            })}
            <dl className="px-3 py-2.5 space-y-1 tabular-nums">
              {Number(order.discount_applied ?? 0) > 0 && <Row label="Promo discount" value={`−£${Number(order.discount_applied).toFixed(2)}`} />}
              <Row label="Delivery fee" value={s.deliveryFeePence === null ? '—' : gbp(s.deliveryFeePence)} />
              <Row label="Charged on Stripe" value={gbp(s.totalPence)} />
              <Row label="Already refunded" value={gbp(s.refundedPence)} />
              {stripe && s.totalPence - s.refundedPence > stripe.refundablePence && stripe.status === 'succeeded' && (
                <Row label="Refunded outside this panel" value={gbp(s.totalPence - s.refundedPence - stripe.refundablePence)} />
              )}
              <Row label="Remaining refundable" value={gbp(s.remainingPence)} strong />
            </dl>
          </section>

          {notCaptured ? (
            <p className="rounded-lg border border-white/8 px-3 py-3 text-sm text-zinc-400">Stripe has no captured payment for this order (status: {stripe!.status}), so there is nothing to refund.</p>
          ) : s.remainingPence > 0 ? (
            <>
              <fieldset>
                <legend className="text-sm font-semibold mb-2">Refund type</legend>
                <div className="grid grid-cols-2 gap-2">
                  {MODES.map((m) => {
                    const disabled = m.id === 'delivery' && (s.deliveryFeePence === null || s.deliveryRefunded)
                    return (
                      <button key={m.id} type="button" disabled={disabled} aria-pressed={mode === m.id} onClick={() => change(setMode)(m.id)}
                        className={`min-h-11 rounded-lg border px-3 text-sm font-semibold disabled:opacity-30 ${mode === m.id ? 'border-brand-red bg-brand-red/15 text-white' : 'border-white/10 text-zinc-300 hover:bg-white/5'}`}>
                        {m.label}
                      </button>
                    )
                  })}
                </div>
                {mode === 'items' && discounted && (
                  <p className="mt-2 rounded-lg border border-sky-500/30 bg-sky-500/10 px-3 py-2 text-xs text-sky-200">
                    Deal/discounted order: item refund values are pro-rated to the {gbp(s.totalPence - (s.deliveryFeePence ?? 0))} paid for food on Stripe
                    {s.deliveryFeePence !== null && <> ({gbp(s.totalPence)} incl. delivery)</>}. Use Custom amount to refund a specific figure.
                  </p>
                )}
              </fieldset>

              {mode === 'custom' && (
                <label className="block">
                  <span className="text-sm font-semibold">Amount (max {gbp(s.remainingPence)})</span>
                  <span className="relative mt-1.5 block">
                    <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-zinc-400">£</span>
                    <input inputMode="decimal" value={custom} onChange={(e) => change(setCustom)(e.target.value)} placeholder="0.00" className={`${inputClass} pl-7 tabular-nums`} aria-invalid={custom !== '' && !quote.ok} />
                  </span>
                </label>
              )}

              <label className="block">
                <span className="text-sm font-semibold">Reason <span className="text-brand-red">*</span></span>
                <select value={reason} onChange={(e) => setReason(e.target.value)} className={`${inputClass} mt-1.5`} required>
                  <option value="">Choose a reason…</option>
                  {REFUND_REASONS.map((r) => <option key={r} value={r}>{r}</option>)}
                </select>
              </label>

              <label className="block">
                <span className="text-sm font-semibold">Internal note <span className="font-normal text-zinc-500">(optional, staff only)</span></span>
                <textarea value={note} onChange={(e) => setNote(e.target.value.slice(0, NOTE_MAX))} rows={2} className={`${inputClass} mt-1.5`} />
              </label>

              {!quote.ok && (mode !== 'items' || items.length > 0) && (mode !== 'custom' || custom !== '') && (
                <p className="text-sm text-amber-300">{quote.error}</p>
              )}
              {error && <p role="alert" className="flex gap-2 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-300"><AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />{error}</p>}
            </>
          ) : (
            <p className="rounded-lg border border-white/8 px-3 py-3 text-sm text-zinc-400">This order has been fully refunded.</p>
          )}

          {(order.refunds ?? []).length > 0 && (
            <section>
              <h3 className="text-sm font-semibold mb-2">Previous refunds</h3>
              <ul className="space-y-1.5 text-xs">
                {order.refunds.map((r) => (
                  <li key={r.id} className="flex justify-between gap-3 text-zinc-400">
                    <span className="min-w-0 truncate">{when(r.created_at)} · {r.reason} · {r.issued_by_email}</span>
                    <span className={`tabular-nums font-semibold ${r.status === 'failed' ? 'text-red-400 line-through' : 'text-zinc-200'}`}>{gbp(r.amount_pence)}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>

        {s.remainingPence > 0 && !notCaptured && (
          <div className="border-t border-white/10 px-5 py-4">
            <button type="button" disabled={!canSubmit} onClick={() => setConfirming(true)}
              className="w-full min-h-12 rounded-lg bg-brand-red font-bold text-white disabled:opacity-40 tabular-nums">
              {quote.ok ? `Refund ${gbp(quote.amountPence)}` : 'Refund'}
            </button>
            {!reason && quote.ok && <p className="mt-2 text-center text-xs text-zinc-500">Choose a reason to continue.</p>}
          </div>
        )}
      </div>

      {confirming && quote.ok && (
        <div className="absolute inset-0 z-10 grid place-items-center bg-black/70 p-4" role="alertdialog" aria-modal="true" aria-labelledby="confirm-title">
          <div className="w-full max-w-sm rounded-xl border border-white/10 bg-[#171515] p-5 space-y-4">
            <h3 id="confirm-title" className="font-heading text-lg font-black">Refund {gbp(quote.amountPence)}?</h3>
            <p className="text-sm text-zinc-300">
              {gbp(quote.amountPence)} goes back to {order.customer_name || 'the customer'}&apos;s card for {orderRef(order.id)} ({reason}). This cannot be undone.
            </p>
            <div className="flex gap-2">
              <button type="button" onClick={() => setConfirming(false)} disabled={busy} className="flex-1 min-h-11 rounded-lg border border-white/10 font-semibold">Cancel</button>
              <button type="button" onClick={submit} disabled={busy} className="flex-1 min-h-11 rounded-lg bg-brand-red font-bold inline-flex items-center justify-center gap-2 tabular-nums">
                {busy && <Loader2 className="w-4 h-4 animate-spin" />}Refund {gbp(quote.amountPence)}
              </button>
            </div>
          </div>
        </div>
      )}
      {issued && (
        <RefundReceiptModal
          refundId={issued.id}
          title={`Refund of ${gbp(issued.amountPence)} processed${getPrinterWidth() === null ? ' — Do you want to print the refund receipt?' : ''}`}
          firstPrint
          dismissLabel="Skip / Done"
          onClose={() => setIssued(null)}
        />
      )}
    </div>
  )
}

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={`flex justify-between ${strong ? 'font-bold text-white pt-1' : 'text-zinc-400'}`}>
      <dt>{label}</dt><dd>{value}</dd>
    </div>
  )
}
