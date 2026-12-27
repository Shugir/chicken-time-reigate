'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import toast from 'react-hot-toast'
import { ChevronLeft, ChevronRight, ClipboardList, Eye, Loader2 } from 'lucide-react'
import AdminSidebar from '@/components/admin/admin-sidebar'
import { usePermissions } from '@/components/admin/permissions-provider'
import {
  CancelOrderDialog, OrderControls, type AssignableDriver, type ManagedOrder, type StepExtras,
} from '@/components/admin/orders/OrderControls'
import { usePrintOnce } from '@/components/admin/receipts/PrintPortal'
import { ReceiptDrawer } from '@/components/admin/receipts/ReceiptDrawer'
import { STATUS_BADGE } from '@/components/admin/receipts/utils'
import { ORDER_VIEWS, orderStatusLabel, type OrderView, type WorkflowAction } from '@/lib/orders/workflow'
import { ORDERS_DISPATCH_PERMISSION } from '@/lib/staff/promote'
import { formatDateMedium, formatTime } from '@/lib/utils/format-date'

interface OrdersResponse {
  orders: ManagedOrder[]
  drivers: AssignableDriver[]
  total: number
  pages: number
}

const DONE: Record<WorkflowAction, string> = {
  accept: 'Order accepted',
  ready: 'Order marked ready',
  assign: 'Driver assigned',
  complete: 'Order completed',
  cancel: 'Order cancelled',
}

// ponytail: polled, not realtime. /ops is the live board; use its keep-alive hook here if 15s is too slow.
const REFRESH_MS = 15_000

export default function OrdersPage() {
  const { can } = usePermissions()
  const canManage = can(ORDERS_DISPATCH_PERMISSION)

  const [view, setView] = useState<OrderView>('active')
  const [search, setSearch] = useState('')
  const [q, setQ] = useState('')
  const [page, setPage] = useState(1)
  const [data, setData] = useState<OrdersResponse | null>(null)
  const [error, setError] = useState('')
  const [openId, setOpenId] = useState<string | null>(null)
  const [cancelling, setCancelling] = useState<ManagedOrder | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  const { printing, print } = usePrintOnce()
  const latest = useRef(0)

  const load = useCallback(async () => {
    const request = ++latest.current
    try {
      const res = await fetch(`/api/admin/orders?${new URLSearchParams({ view, q, page: String(page) })}`)
      const body = await res.json()
      if (!res.ok) throw new Error(body?.error ?? `HTTP ${res.status}`)
      // A slower, older answer never replaces a newer one.
      if (request !== latest.current) return
      setData(body)
      setError('')
    } catch (e) {
      if (request === latest.current) setError(e instanceof Error ? e.message : 'Could not load orders')
    }
  }, [view, q, page])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- async fetch, not a synchronous setState
    void load()
    const timer = setInterval(() => { if (!document.hidden) void load() }, REFRESH_MS)
    return () => clearInterval(timer)
  }, [load])

  // Type to search, once typing pauses
  useEffect(() => {
    const timer = setTimeout(() => {
      if (search.trim() === q) return
      setQ(search.trim()); setPage(1); setData(null)
    }, 350)
    return () => clearTimeout(timer)
  }, [search, q])

  function show(next: OrderView) {
    if (next === view) return
    setView(next); setPage(1); setData(null)
  }

  async function step(order: ManagedOrder, action: WorkflowAction, extras: StepExtras = {}) {
    setBusyId(order.id)
    try {
      const res = await fetch(`/api/admin/orders/${order.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, ...extras }),
      })
      const body = await res.json().catch(() => null)
      if (!res.ok) throw new Error(body?.error ?? `HTTP ${res.status}`)
      toast.success(DONE[action])
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not update the order')
    }
    // Also after a refusal: it usually means the order moved on elsewhere.
    await load()
    setBusyId((current) => (current === order.id ? null : current))
  }

  const orders = data?.orders ?? []
  const open = orders.find((o) => o.id === openId) ?? null
  const closeDrawer = useCallback(() => { if (!cancelling) setOpenId(null) }, [cancelling])

  const controls = (order: ManagedOrder) => (
    <OrderControls
      order={order}
      drivers={data?.drivers ?? []}
      busy={busyId === order.id}
      onStep={(action, extras) => void step(order, action, extras)}
      onCancel={() => setCancelling(order)}
    />
  )

  return (
    <div className="min-h-screen bg-zinc-950 text-white">
      <AdminSidebar />
      <main className="min-w-0">
        <header className="border-b border-zinc-800/60 px-4 py-5 sm:px-8">
          <div className="flex flex-wrap items-center gap-3">
            <ClipboardList className="h-5 w-5 text-brand-red" aria-hidden="true" />
            <h1 className="text-xl font-bold sm:text-2xl">Orders</h1>
            {!canManage && (
              <span className="inline-flex items-center gap-1.5 rounded-md bg-zinc-800 px-2.5 py-1 text-xs text-zinc-300">
                <Eye className="h-3.5 w-3.5" aria-hidden="true" /> View only
              </span>
            )}
          </div>
          <p className="mt-1 text-sm text-zinc-400">
            {canManage ? 'Move orders along and assign drivers.' : 'Ask an owner or admin if you need to update orders.'}
          </p>
        </header>

        <div className="space-y-3 border-b border-zinc-800/60 px-4 py-4 sm:px-8">
          <div role="group" aria-label="Filter orders by status" className="flex flex-wrap gap-1.5">
            {ORDER_VIEWS.map((v) => (
              <button
                key={v.key}
                type="button"
                aria-pressed={view === v.key}
                onClick={() => show(v.key)}
                className={`min-h-11 rounded-lg px-3 text-xs font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-red ${
                  view === v.key ? 'bg-brand-red text-white' : 'bg-zinc-900 text-zinc-400 hover:text-white'
                }`}
              >
                {v.label}
              </button>
            ))}
          </div>
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label="Search orders"
            placeholder="Search by name, postcode, order ID, phone…"
            className="min-h-11 w-full rounded-lg border border-zinc-700 bg-zinc-900 px-4 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-brand-red"
          />
        </div>

        <div className="px-4 py-6 sm:px-8">
          {error && (
            <div role="alert" className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">
              <span>Could not load orders: {error}</span>
              <button type="button" onClick={() => void load()} className="min-h-11 font-bold text-white underline">Try again</button>
            </div>
          )}
          {!data ? (
            !error && <div className="flex h-48 items-center justify-center"><Loader2 className="h-8 w-8 animate-spin text-zinc-600" aria-label="Loading orders" /></div>
          ) : orders.length === 0 ? (
            <p className="rounded-2xl border border-zinc-800 bg-zinc-900 p-12 text-center text-sm text-zinc-400">
              {q ? 'No orders match your search in this list.' : 'No orders here right now.'}
            </p>
          ) : (
            <ul className="space-y-3">
              {orders.map((order) => (
                <li key={order.id} data-order={order.id} className="rounded-2xl border border-white/10 bg-zinc-900 p-4 xl:flex xl:items-center xl:gap-6">
                  <button
                    type="button"
                    onClick={() => setOpenId(order.id)}
                    className="block w-full min-w-0 rounded-lg text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-red xl:flex-1"
                  >
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-white">#{order.id.slice(-6).toUpperCase()}</span>
                      <span className={`rounded-md px-2 py-0.5 text-[11px] font-semibold ${STATUS_BADGE[order.status] ?? 'bg-zinc-800 text-zinc-400'}`}>
                        {orderStatusLabel(order.status)}
                      </span>
                      <span className="text-xs text-zinc-400">{order.order_type === 'pickup' ? 'Collection' : 'Delivery'}</span>
                      <span className="ml-auto text-sm font-bold tabular-nums text-white">£{order.total_amount.toFixed(2)}</span>
                    </span>
                    <span className="mt-1.5 block break-words text-sm text-zinc-300">
                      {[order.customer_name ?? 'No name', order.delivery_postcode].filter(Boolean).join(' · ')}
                    </span>
                    <span className="mt-0.5 block text-xs tabular-nums text-zinc-400">
                      {formatDateMedium(order.created_at)}, {formatTime(order.created_at)}
                      {order.driver_name && <> · Driver: {order.driver_name}</>}
                    </span>
                  </button>
                  {canManage && <div className="mt-3 border-t border-white/10 pt-3 xl:mt-0 xl:w-[34rem] xl:shrink-0 xl:border-0 xl:pt-0">{controls(order)}</div>}
                </li>
              ))}
            </ul>
          )}

          {data && data.pages > 1 && (
            <nav aria-label="Pages" className="mt-6 flex items-center justify-between gap-3">
              <span className="text-xs tabular-nums text-zinc-400">Page {page} of {data.pages} · {data.total} orders</span>
              <span className="flex gap-2">
                <button type="button" aria-label="Previous page" disabled={page <= 1} onClick={() => setPage(page - 1)} className="flex h-11 w-11 items-center justify-center rounded-lg border border-zinc-700 text-zinc-300 hover:text-white disabled:opacity-30">
                  <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                </button>
                <button type="button" aria-label="Next page" disabled={page >= data.pages} onClick={() => setPage(page + 1)} className="flex h-11 w-11 items-center justify-center rounded-lg border border-zinc-700 text-zinc-300 hover:text-white disabled:opacity-30">
                  <ChevronRight className="h-4 w-4" aria-hidden="true" />
                </button>
              </span>
            </nav>
          )}
        </div>
      </main>

      <ReceiptDrawer order={open} onClose={closeDrawer} onPrint={print} printing={printing} actions={open && canManage ? controls(open) : undefined} />
      {cancelling && (
        <CancelOrderDialog
          order={cancelling}
          onKeep={() => setCancelling(null)}
          onConfirm={(extras) => { setCancelling(null); void step(cancelling, 'cancel', extras) }}
        />
      )}
    </div>
  )
}
