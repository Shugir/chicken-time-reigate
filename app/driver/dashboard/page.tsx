'use client'

import { useState, useCallback, useMemo, useRef } from 'react'
import { useRouter } from 'next/navigation'
import { signInTo } from '@/lib/safe-next'
import { supabase } from '@/lib/supabase-browser'
import { useOpsKeepAlive, type KeepAliveChannelSpec, type AuthorizedFetcher } from '@/lib/ops/use-ops-keep-alive'
import { LiveStatusBadge, LiveStatusBar } from '@/components/ops/LiveStatusBadge'
import BagManifest from '@/components/driver/BagManifest'
import { InstallAppControl } from '@/components/pwa/InstallAppControl'
import { PushToggleButton } from '@/components/pwa/PushToggleButton'
import { useNewAssignmentAlert } from '@/lib/driver/use-new-assignment-alert'
import { ASSIGNMENT_EVENT, driverTopic, newAssignmentBanner } from '@/lib/driver/alerts'
import { shiftStripLabel, type DriverCompletedOrder, type DriverOrderItem, type ShiftSummary } from '@/lib/driver/view'
import { londonTime } from '@/lib/track/london-time'
import toast from 'react-hot-toast'
import {
  MapPin, Phone, MessageSquare, Truck, CheckCircle,
  Loader2, RefreshCw, LogOut, User, StickyNote, AlertCircle,
  Bell, Clock, Ban, X, Volume2, VolumeX,
} from 'lucide-react'

interface Order {
  id: string
  customer_name: string | null
  customer_phone: string | null
  delivery_address: string | null
  delivery_postcode: string | null
  customer_notes: string | null
  driver_notes: string | null
  total_amount: number
  created_at: string
  stop_sequence: number
  /** Deal and standalone lines, grouped for the bag check by lib/orders/packing-view. */
  order_items: DriverOrderItem[]
}

/** Why the board refused to load, so the phone can say which one it is. */
type DeniedReason = 'unlinked' | 'inactive' | null

function mapsUrl(address: string | null, postcode: string | null) {
  const dest = [address, postcode].filter(Boolean).join(', ')
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(dest)}`
}

function multiStopMapsUrl(orders: Order[]) {
  if (orders.length === 0) return null
  const stops = orders.map((o) =>
    [o.delivery_address, o.delivery_postcode].filter(Boolean).join(', '),
  )
  if (stops.length === 1) return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(stops[0])}`
  const destination = encodeURIComponent(stops[stops.length - 1])
  const waypoints = stops.slice(0, -1).map(encodeURIComponent).join('|')
  return `https://www.google.com/maps/dir/?api=1&destination=${destination}&waypoints=${waypoints}`
}

/** Finished drops, newest first. Read-only: the money is a badge, not an action. */
function CompletedList({ completed }: { completed: DriverCompletedOrder[] }) {
  if (completed.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-20 text-center">
        <div className="w-20 h-20 bg-zinc-800 rounded-3xl flex items-center justify-center mb-5">
          <CheckCircle className="w-10 h-10 text-zinc-600" />
        </div>
        <p className="text-zinc-300 font-black text-xl">No deliveries completed yet today</p>
        <p className="text-zinc-600 text-base mt-2">Finished drops appear here as you deliver.</p>
      </div>
    )
  }

  return (
    <ul className="space-y-3" data-driver-completed>
      {completed.map((order) => (
        <li
          key={order.id}
          data-completed-order={order.id}
          className="flex items-center gap-3 rounded-2xl border border-zinc-800 bg-zinc-900 px-4 py-3"
        >
          <div className="w-10 h-10 rounded-2xl bg-emerald-500/15 flex items-center justify-center shrink-0">
            <CheckCircle className="w-5 h-5 text-emerald-400" aria-hidden="true" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-baseline gap-2">
              <p className="font-mono font-black text-white text-base tracking-wide">#{order.id.slice(-6).toUpperCase()}</p>
              {order.delivery_postcode && (
                <p className="text-[11px] font-black text-zinc-400 uppercase tracking-widest truncate">{order.delivery_postcode}</p>
              )}
            </div>
            <p className="text-xs text-zinc-500 truncate">{order.customer_name ?? 'Customer'}</p>
          </div>
          <div className="text-right shrink-0">
            <p className="text-sm font-black text-white tabular-nums inline-flex items-center gap-1">
              <Clock className="w-3.5 h-3.5 text-zinc-500" aria-hidden="true" />
              {londonTime(order.delivered_at)}
            </p>
            <p className="text-[11px] text-zinc-500 tabular-nums">
              {order.itemCount} {order.itemCount === 1 ? 'item' : 'items'}
            </p>
          </div>
        </li>
      ))}
    </ul>
  )
}

const REFUSE_REASONS = ['Too far', 'Vehicle issue', 'Too busy', 'Other'] as const

/** The API's own error text, so a failure is never silent on the phone. */
async function errorMessage(res: Response): Promise<string> {
  const body = await res.json().catch(() => null) as { error?: string } | null
  return body?.error ?? `Something went wrong (${res.status}). Please try again.`
}

export default function DriverDashboard() {
  const router = useRouter()
  const [orders, setOrders] = useState<Order[]>([])
  const [completedToday, setCompletedToday] = useState<DriverCompletedOrder[]>([])
  const [shiftSummary, setShiftSummary] = useState<ShiftSummary | null>(null)
  const [dealNames, setDealNames] = useState<Record<string, string>>({})
  const [tab, setTab] = useState<'active' | 'completed'>('active')
  const [alertsOn, setAlertsOn] = useState(true)
  const [loaded, setLoaded] = useState(false)
  const [loading, setLoading] = useState(true)
  const [accessDenied, setAccessDenied] = useState(false)
  const [deniedReason, setDeniedReason] = useState<DeniedReason>(null)
  const [updating, setUpdating] = useState<string | null>(null)
  const [flash, setFlash] = useState<{ id: string; msg: string } | null>(null)
  const [driverId, setDriverId] = useState<string | null>(null)
  const [driverName, setDriverName] = useState<string | null>(null)
  const [returnModal, setReturnModal] = useState<string | null>(null) // orderId
  const [returnReason, setReturnReason] = useState('')
  const [refuseFor, setRefuseFor] = useState<string | null>(null) // orderId
  const [refuseReason, setRefuseReason] = useState<string | null>(null)
  const [refusing, setRefusing] = useState(false)

  // The 401-healing fetch supplied by the keep-alive hook. The driver's shift is long
  // enough that the access token will expire mid-shift, so a plain fetch would drop them
  // on the sign-in page instead of quietly renewing.
  const fetcherRef = useRef<AuthorizedFetcher>((input, init) => fetch(input, init))
  const rememberFetcher = useCallback((f: AuthorizedFetcher) => { fetcherRef.current = f }, [])

  const fetchOrders = useCallback(async () => {
    const res = await fetcherRef.current('/api/driver/orders')
    if (res.status === 401) { router.push(signInTo('/driver')); return }
    if (res.status === 403) {
      // 'unlinked' and 'inactive' need different words: call your manager about a missing
      // profile, or about a paused one before starting a shift.
      const body = await res.json().catch(() => ({} as { reason?: DeniedReason }))
      setDeniedReason(body.reason === 'unlinked' || body.reason === 'inactive' ? body.reason : null)
      setAccessDenied(true)
      setLoading(false)
      return
    }
    if (!res.ok) throw new Error(`driver orders: ${res.status}`)
    const data = await res.json()
    setOrders(
      (data.orders ?? []).slice().sort(
        (a: Order, b: Order) => (a.stop_sequence ?? 1) - (b.stop_sequence ?? 1),
      ),
    )
    setCompletedToday(data.completedToday ?? [])
    setShiftSummary(data.shiftSummary ?? null)
    setDealNames(data.dealNames ?? {})
    setDriverId((prev) => prev ?? (data.driver_id as string | null) ?? null)
    setDriverName((prev) => prev ?? (data.driver_name as string | null) ?? null)
    setLoaded(true)
    setLoading(false)
  }, [router])

  const driverChannel: KeepAliveChannelSpec | null = useMemo(() => {
    if (!driverId) return null
    return {
      name: driverTopic(driverId),
      create: () => supabase
        .channel(driverTopic(driverId))
        .on('postgres_changes', {
          event: '*', schema: 'public', table: 'orders',
          filter: `driver_id=eq.${driverId}`,
        }, () => { void fetchOrders() })
        // RLS hides a dispatched order from the driver's socket, so the server also pings
        // this topic whenever it assigns or unassigns one. Refetch straight away.
        .on('broadcast', { event: ASSIGNMENT_EVENT }, () => { void fetchOrders() }),
    }
  }, [driverId, fetchOrders])

  // Live for the whole shift: reconnect after a dead socket or a Maps round-trip,
  // safety-net poll so an assignment can never be missed, wake lock while on screen.
  const live = useOpsKeepAlive(fetchOrders, {
    channel: driverChannel,
    onAuthorizedFetch: rememberFetcher,
  })

  // One chime per genuinely new stop — never on first paint, never on an unchanged poll.
  const orderIds = useMemo(() => orders.map((o) => o.id), [orders])
  const [newBanner, setNewBanner] = useState<string | null>(null)
  const { notifyNow } = useNewAssignmentAlert({
    orderIds, alertsOn, ready: loaded,
    onNew: (ids) => setNewBanner(newAssignmentBanner(ids)),
  })

  async function handleAction(orderId: string, action: 'delivered' | 'return_to_kitchen', return_reason?: string) {
    setUpdating(orderId)
    const res = await fetcherRef.current(`/api/driver/orders/${orderId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, ...(return_reason ? { return_reason } : {}) }),
    })
    if (res.ok) {
      const msg = action === 'delivered' ? '✅ Marked as delivered!' : '↩️ Returned to kitchen'
      setFlash({ id: orderId, msg })
      setTimeout(() => setFlash(null), 2500)
      await fetchOrders()
    } else {
      toast.error(await errorMessage(res))
    }
    setUpdating(null)
  }

  async function handleRefuseConfirm() {
    if (!refuseFor || refusing) return
    const orderId = refuseFor
    setRefusing(true)
    try {
      const res = await fetcherRef.current(`/api/driver/orders/${orderId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'refuse', ...(refuseReason ? { reason: refuseReason } : {}) }),
      })
      if (!res.ok) { toast.error(await errorMessage(res)); return }
      setOrders((prev) => prev.filter((o) => o.id !== orderId))
      setRefuseFor(null)
      setRefuseReason(null)
      toast.success(`Refused #${orderId.slice(-6).toUpperCase()}: sent back to Dispatch`)
      void fetchOrders()
    } catch {
      toast.error('No connection. Check your signal and try again.')
    } finally {
      setRefusing(false)
    }
  }

  async function handleReturnConfirm() {
    if (!returnModal || !returnReason.trim()) return
    const orderId = returnModal
    setReturnModal(null)
    await handleAction(orderId, 'return_to_kitchen', returnReason.trim())
    setReturnReason('')
  }

  async function handleSignOut() {
    await supabase.auth.signOut()
    router.push(signInTo('/driver'))
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-zinc-950 flex items-center justify-center">
        <Loader2 className="w-12 h-12 text-white animate-spin" />
      </div>
    )
  }

  if (accessDenied) {
    // Two different problems, two different fixes: a missing profile is an admin job, a
    // paused one is the manager's call before the shift starts. Saying "not linked" to a
    // paused driver (or the reverse) sends them to the wrong person.
    const copy = deniedReason === 'inactive'
      ? {
          title: 'Driver Profile Paused',
          body: 'Your driver profile is currently paused/inactive. Contact your manager before starting a shift.',
        }
      : deniedReason === 'unlinked'
        ? {
            title: 'No Driver Profile',
            body: 'Your account is not linked to a driver profile yet. Contact your manager.',
          }
        : {
            title: 'Not a Driver',
            body: 'Your account does not have access to the driver board. Contact your manager.',
          }

    return (
      <div className="min-h-screen bg-zinc-950 flex items-center justify-center px-6">
        <div className="max-w-md w-full text-center">
          <div className="w-20 h-20 bg-red-500/20 rounded-full flex items-center justify-center mx-auto mb-5">
            <Truck className="w-10 h-10 text-red-400" />
          </div>
          <h1 className="text-2xl font-black text-white mb-3">{copy.title}</h1>
          <p className="text-zinc-400 text-lg" data-driver-denied-reason={deniedReason ?? 'unknown'}>{copy.body}</p>
          <button
            onClick={handleSignOut}
            className="mt-8 flex items-center gap-3 mx-auto px-8 py-4 rounded-2xl bg-zinc-800 text-white font-bold text-lg active:bg-zinc-700"
          >
            <LogOut className="w-5 h-5" />
            Sign Out
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="fixed inset-0 z-[200] bg-zinc-950 text-white overflow-auto">
      <div className="max-w-md mx-auto px-4 pb-10">

        <LiveStatusBar status={live.status} sessionExpired={live.sessionExpired} className="-mx-4" />

        {/* Header */}
        <header className="flex items-center justify-between gap-2 py-4 border-b border-zinc-800 sticky top-0 bg-zinc-950 z-10">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-10 h-10 bg-brand-red rounded-2xl flex items-center justify-center shrink-0">
              <Truck className="w-5 h-5 text-white" />
            </div>
            <div className="min-w-0">
              <p className="font-black text-white text-base leading-none truncate">
                {driverName ?? 'Driver'}
              </p>
              <p className="text-xs text-zinc-500 mt-1 truncate">Chicken Time Reigate</p>
            </div>
          </div>
          <button
            onClick={handleSignOut}
            className="w-11 h-11 rounded-2xl bg-zinc-800 active:bg-zinc-700 flex items-center justify-center"
            aria-label="Sign out"
          >
            <LogOut className="w-5 h-5 text-zinc-300" />
          </button>
        </header>

        {/* Its own slim row with the live state and the shift controls, so the header
            keeps the driver's name and restaurant readable on a 375px phone. */}
        <div className="pt-3 flex flex-wrap items-center justify-between gap-2">
          <LiveStatusBadge status={live.status} lastSyncedAt={live.lastSyncedAt} />
          <div className="flex items-center gap-1.5">
            <InstallAppControl appName="CT Driver" compact />
            <PushToggleButton role="driver" compact />
            {/* Sound: the one control a driver must be able to hit with gloves on, so it
                is a labelled 44px target rather than a bare icon. The tap also unlocks
                audio, which is how a phone allows the chime at all. */}
            <button
              type="button"
              onClick={() => { setAlertsOn((v) => !v); notifyNow() }}
              aria-pressed={alertsOn}
              aria-label={alertsOn ? 'Sound on. Tap to mute.' : 'Sound off. Tap to turn on.'}
              data-driver-alerts={alertsOn ? 'on' : 'off'}
              className={`h-11 min-w-11 px-2.5 rounded-2xl inline-flex items-center gap-1.5 text-[11px] font-black uppercase tracking-wide transition-colors ${
                alertsOn ? 'bg-emerald-500/20 text-emerald-300' : 'bg-zinc-800 text-zinc-400'
              }`}
            >
              {alertsOn ? <Volume2 className="w-4 h-4" aria-hidden="true" /> : <VolumeX className="w-4 h-4" aria-hidden="true" />}
              <span>{alertsOn ? 'Sound On' : 'Sound Off'}</span>
            </button>
            <button
              onClick={() => void live.syncNow()}
              className="w-11 h-11 rounded-2xl bg-zinc-800 active:bg-zinc-700 flex items-center justify-center"
              aria-label="Refresh"
            >
              <RefreshCw className="w-5 h-5 text-zinc-300" />
            </button>
          </div>
        </div>

        {newBanner && (
          <div
            role="alert"
            data-driver-new-banner
            className="mt-4 flex items-center gap-3 pl-4 pr-1.5 py-1.5 bg-brand-red/20 border border-brand-red/50 rounded-2xl"
          >
            <Bell className="w-5 h-5 text-red-300 shrink-0" aria-hidden="true" />
            <p className="flex-1 min-w-0 font-black text-white text-sm tabular-nums break-words">{newBanner}</p>
            <button
              type="button"
              onClick={() => setNewBanner(null)}
              aria-label="Dismiss"
              className="w-11 h-11 shrink-0 rounded-xl flex items-center justify-center text-red-200 active:bg-white/10"
            >
              <X className="w-5 h-5" aria-hidden="true" />
            </button>
          </div>
        )}

        {/* Flash message */}
        {flash && (
          <div className="mt-4 px-5 py-4 bg-emerald-500/20 border border-emerald-500/30 rounded-2xl text-emerald-300 font-bold text-lg text-center">
            {flash.msg}
          </div>
        )}

        {/* Tabs + shift strip. Completed deliveries are one tap away rather than a second
            stack under the live stops a driver is working through. */}
        <div className="mt-4 grid grid-cols-2 gap-2" role="tablist" aria-label="Deliveries">
          <button
            role="tab"
            type="button"
            aria-selected={tab === 'active'}
            onClick={() => setTab('active')}
            data-driver-tab="active"
            className={`min-h-11 rounded-2xl px-2 text-sm font-black tracking-wide whitespace-nowrap transition-colors ${
              tab === 'active' ? 'bg-white text-black' : 'bg-zinc-900 text-zinc-400 border border-zinc-800'
            }`}
          >
            Active ({orders.length})
          </button>
          <button
            role="tab"
            type="button"
            aria-selected={tab === 'completed'}
            onClick={() => setTab('completed')}
            data-driver-tab="completed"
            className={`min-h-11 rounded-2xl px-2 text-sm font-black tracking-wide whitespace-nowrap transition-colors ${
              tab === 'completed' ? 'bg-white text-black' : 'bg-zinc-900 text-zinc-400 border border-zinc-800'
            }`}
          >
            Completed ({completedToday.length})
          </button>
        </div>

        {shiftSummary && (
          <div className="mt-2 flex items-center justify-between rounded-xl bg-zinc-900/70 border border-zinc-800 px-3 py-2">
            <span className="text-[11px] font-black uppercase tracking-widest text-zinc-500">Today&apos;s shift</span>
            <span className="text-sm font-black text-white tabular-nums" data-driver-shift>
              {shiftStripLabel(shiftSummary)}
            </span>
          </div>
        )}

        {/* Deliveries */}
        <div className="mt-4">
          {tab === 'completed' ? (
            <CompletedList completed={completedToday} />
          ) : (
          <>
          <p className="text-sm font-bold text-zinc-500 uppercase tracking-widest mb-4">
            Active Deliveries ({orders.length})
          </p>

          {orders.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-20 text-center">
              <div className="w-20 h-20 bg-zinc-800 rounded-3xl flex items-center justify-center mb-5">
                <Truck className="w-10 h-10 text-zinc-600" />
              </div>
              <p className="text-zinc-300 font-black text-2xl">No active deliveries</p>
              <p className="text-zinc-600 text-base mt-2">You&apos;re all clear. Check back soon.</p>
              <button
                onClick={() => void live.syncNow()}
                className="mt-8 flex items-center gap-2 px-6 py-3 rounded-xl bg-zinc-800 active:bg-zinc-700 text-zinc-300 font-bold text-base"
              >
                <RefreshCw className="w-4 h-4" />
                Refresh
              </button>
            </div>
          ) : (
            <>
              {/* Multi-stop route button */}
              {(() => {
                const routeUrl = multiStopMapsUrl(orders)
                return routeUrl ? (
                  <a
                    href={routeUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center justify-center gap-3 w-full py-5 rounded-2xl bg-violet-600 active:bg-violet-500 text-white font-black text-xl tracking-wide shadow-lg shadow-violet-900/40 mb-5"
                  >
                    🗺️ Map Entire Route ({orders.length} stops)
                  </a>
                ) : null
              })()}

              <div className="space-y-5">
                {orders.map((order, idx) => (
                  <div key={order.id} className={`bg-zinc-900 rounded-3xl overflow-hidden shadow-xl ${idx === 0
                    ? 'border-2 border-emerald-500 shadow-emerald-900/30'
                    : 'border border-zinc-700'
                    }`}>

                    {/* NEXT DROP banner */}
                    {idx === 0 && (
                      <div className="flex items-center justify-center gap-2 px-5 py-2.5 bg-emerald-500 text-black font-black text-sm tracking-widest uppercase">
                        ⚡ NEXT DROP — Priority 1
                      </div>
                    )}

                    {/* Order header */}
                    <div className="flex items-center justify-between px-5 py-4 bg-zinc-800/50 border-b border-zinc-700">
                      <div>
                        <div className="flex items-center gap-2 mb-1">
                          <span className={`w-6 h-6 rounded-full flex items-center justify-center text-white font-black text-xs ${idx === 0 ? 'bg-emerald-500' : 'bg-violet-600'
                            }`}>
                            {order.stop_sequence ?? idx + 1}
                          </span>
                          <p className="text-xs text-zinc-500 uppercase tracking-widest font-semibold">Order Ref</p>
                        </div>
                        <p className="font-mono font-black text-white text-2xl tracking-wider">
                          #{order.id.slice(-6).toUpperCase()}
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="text-xs text-zinc-500 uppercase tracking-widest font-semibold">Total</p>
                        <p className="font-black text-white text-2xl">£{Number(order.total_amount).toFixed(2)}</p>
                      </div>
                    </div>

                    {/* Customer info */}
                    <div className="px-5 py-5 space-y-4">

                      {order.customer_name && (
                        <div className="flex items-center gap-4">
                          <div className="w-12 h-12 bg-sky-500/15 rounded-2xl flex items-center justify-center shrink-0">
                            <User className="w-6 h-6 text-sky-400" />
                          </div>
                          <p className="text-white font-black text-2xl leading-tight">{order.customer_name}</p>
                        </div>
                      )}

                      {order.customer_phone && (
                        <a
                          href={`tel:${order.customer_phone}`}
                          className="flex items-center gap-4 active:opacity-60"
                        >
                          <div className="w-12 h-12 bg-emerald-500/15 rounded-2xl flex items-center justify-center shrink-0">
                            <Phone className="w-6 h-6 text-emerald-400" />
                          </div>
                          <p className="text-emerald-400 font-black text-2xl tracking-wide">
                            {order.customer_phone}
                          </p>
                        </a>
                      )}

                      {order.delivery_address && (
                        <div className="flex items-start gap-4">
                          <div className="w-12 h-12 bg-amber-500/15 rounded-2xl flex items-center justify-center shrink-0 mt-1">
                            <MapPin className="w-6 h-6 text-amber-400" />
                          </div>
                          <div>
                            <p className="text-white font-bold text-lg leading-snug">{order.delivery_address}</p>
                            {order.delivery_postcode && (
                              <p className="text-amber-300 font-black text-2xl tracking-widest uppercase mt-1">
                                {order.delivery_postcode}
                              </p>
                            )}
                          </div>
                        </div>
                      )}

                      {order.customer_notes && (
                        <div className="flex items-start gap-4 bg-yellow-400/10 border border-yellow-400/25 rounded-2xl px-4 py-4">
                          <MessageSquare className="w-6 h-6 text-yellow-400 shrink-0 mt-0.5" />
                          <p className="text-yellow-300 font-bold text-lg leading-snug">{order.customer_notes}</p>
                        </div>
                      )}

                      {order.driver_notes && (
                        <div className="flex items-start gap-4 bg-yellow-400/15 border-2 border-yellow-400 rounded-2xl px-4 py-4">
                          <StickyNote className="w-6 h-6 text-yellow-400 shrink-0 mt-0.5" />
                          <div>
                            <p className="text-yellow-400 font-black text-xs uppercase tracking-widest mb-1">Note</p>
                            <p className="text-yellow-200 font-bold text-lg leading-snug">{order.driver_notes}</p>
                          </div>
                        </div>
                      )}
                    </div>

                    {/* What must be in the bag: deal boxes and their contents, then the
                        standalone items, grouped by the same rules the kitchen packs by. */}
                    <div className="px-5 pb-5">
                      <BagManifest items={order.order_items ?? []} dealNames={dealNames} />
                    </div>

                    {/* Action buttons */}
                    <div className="px-5 pb-5 space-y-3">

                      {/* Navigate */}
                      <a
                        href={mapsUrl(order.delivery_address, order.delivery_postcode)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex items-center justify-center gap-3 w-full py-6 rounded-2xl bg-sky-500 active:bg-sky-400 text-white font-black text-2xl tracking-wide shadow-lg shadow-sky-900/40"
                      >
                        🗺️ Navigate
                      </a>

                      {/* Mark Delivered — full-width primary CTA */}
                      <button
                        onClick={() => handleAction(order.id, 'delivered')}
                        disabled={updating === order.id}
                        className="w-full flex items-center justify-center gap-3 py-6 rounded-2xl bg-emerald-500 active:bg-emerald-400 text-white font-black text-2xl tracking-wide shadow-lg shadow-emerald-900/40 disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        {updating === order.id ? (
                          <Loader2 className="w-7 h-7 animate-spin" />
                        ) : (
                          <>
                            <CheckCircle className="w-7 h-7" />
                            <span>Mark Delivered</span>
                          </>
                        )}
                      </button>

                      {/* Report Issue — smaller secondary */}
                      <button
                        onClick={() => { setReturnModal(order.id); setReturnReason('') }}
                        disabled={updating === order.id}
                        className="w-full flex items-center justify-center gap-2 py-4 rounded-2xl bg-red-500/20 border-2 border-red-500/40 active:bg-red-500/30 text-red-400 font-black text-base disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        {updating === order.id ? (
                          <Loader2 className="w-5 h-5 animate-spin" />
                        ) : (
                          <>
                            <AlertCircle className="w-5 h-5" />
                            <span>⚠️ Report Issue / Failed</span>
                          </>
                        )}
                      </button>

                      {/* Refuse — hand the delivery back to Dispatch before leaving */}
                      <button
                        type="button"
                        data-testid="refuse-delivery"
                        onClick={() => { setRefuseFor(order.id); setRefuseReason(null) }}
                        disabled={updating === order.id}
                        className="w-full min-h-11 flex items-center justify-center gap-2 py-3 rounded-2xl border border-zinc-700 active:bg-zinc-800 text-zinc-300 font-bold text-base disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        <Ban className="w-5 h-5" aria-hidden="true" />
                        <span>Refuse delivery</span>
                      </button>

                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
          </>
          )}
        </div>

      </div>

      {/* Refuse sheet */}
      {refuseFor && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 backdrop-blur-sm" onClick={() => !refusing && setRefuseFor(null)}>
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="refuse-title"
            className="bg-zinc-900 border border-zinc-700 rounded-t-3xl p-6 w-full max-w-md shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <p id="refuse-title" className="font-black text-white text-lg">Refuse #{refuseFor.slice(-6).toUpperCase()}?</p>
            <p className="text-sm text-zinc-400 mt-0.5 mb-5">It goes back to Dispatch to reassign. Reason is optional.</p>

            <div className="grid grid-cols-2 gap-3 mb-5" role="group" aria-label="Reason">
              {REFUSE_REASONS.map((r) => (
                <button
                  key={r}
                  type="button"
                  aria-pressed={refuseReason === r}
                  onClick={() => setRefuseReason((cur) => (cur === r ? null : r))}
                  className={`min-h-11 py-3 rounded-2xl text-sm font-black border transition-colors ${refuseReason === r
                    ? 'bg-red-500/30 border-red-500/50 text-red-200'
                    : 'bg-zinc-800 border-zinc-700 text-zinc-300 active:bg-zinc-700'}`}
                >
                  {r}
                </button>
              ))}
            </div>

            <div className="flex gap-3">
              <button
                type="button"
                onClick={() => setRefuseFor(null)}
                disabled={refusing}
                className="flex-1 min-h-11 py-4 rounded-2xl border border-zinc-700 text-zinc-300 font-black text-lg active:bg-zinc-800 disabled:opacity-50"
              >
                Keep it
              </button>
              <button
                type="button"
                data-testid="confirm-refuse"
                onClick={handleRefuseConfirm}
                disabled={refusing}
                className="flex-1 min-h-11 py-4 rounded-2xl bg-red-500 active:bg-red-400 text-white font-black text-lg disabled:opacity-60 flex items-center justify-center gap-2"
              >
                {refusing ? <Loader2 className="w-5 h-5 animate-spin" aria-hidden="true" /> : <Ban className="w-5 h-5" aria-hidden="true" />}
                {refusing ? 'Refusing…' : 'Confirm refuse'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Return reason modal */}
      {returnModal && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 backdrop-blur-sm">
          <div className="bg-zinc-900 border border-zinc-700 rounded-t-3xl p-6 w-full max-w-md shadow-2xl">
            <div className="flex items-center justify-between mb-5">
              <div>
                <p className="font-black text-white text-lg">Why returning?</p>
                <p className="text-sm text-zinc-500 mt-0.5">Select a reason before sending back</p>
              </div>
              <button
                onClick={() => setReturnModal(null)}
                className="p-2 rounded-xl text-zinc-500 active:bg-zinc-800 text-xl"
              >
                ✕
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3 mb-4">
              {['Damaged', 'No Customer Answer', 'Customer Return', 'Refused Delivery'].map((r) => (
                <button
                  key={r}
                  onClick={() => setReturnReason(r)}
                  className={`py-4 rounded-2xl text-sm font-black transition-colors border ${returnReason === r
                    ? 'bg-red-500/30 border-red-500/50 text-red-300'
                    : 'bg-zinc-800 border-zinc-700 text-zinc-300 active:bg-zinc-700'
                    }`}
                >
                  {r}
                </button>
              ))}
            </div>

            <input
              type="text"
              value={returnReason}
              onChange={(e) => setReturnReason(e.target.value)}
              placeholder="Or type your own reason…"
              className="w-full bg-zinc-800 border border-zinc-700 rounded-2xl px-4 py-4 text-white text-base placeholder:text-zinc-600 focus:outline-none focus:ring-2 focus:ring-red-500 mb-4"
            />

            <div className="flex gap-3">
              <button
                onClick={() => setReturnModal(null)}
                className="flex-1 py-5 rounded-2xl border border-zinc-700 text-zinc-400 font-black text-lg active:bg-zinc-800"
              >
                Cancel
              </button>
              <button
                onClick={handleReturnConfirm}
                disabled={!returnReason.trim()}
                className="flex-1 py-5 rounded-2xl bg-red-500 active:bg-red-400 text-white font-black text-lg disabled:opacity-40 flex items-center justify-center gap-2"
              >
                <AlertCircle className="w-5 h-5" />
                Confirm Return
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
