'use client'

import { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { signInTo } from '@/lib/safe-next'
import { boardNavLinks } from '@/lib/ops/scope'
import { usePermissions } from '@/components/admin/permissions-provider'
import { supabase } from '@/lib/supabase-browser'
import {
  ChefHat, CheckCircle, Clock, RefreshCw, Volume2, VolumeX, Printer,
  ArrowLeft, LogOut, Truck, AlertTriangle, MapPin, Phone, MessageSquare, User, Search,
  Check, X, MoreHorizontal,
} from 'lucide-react'

import {
  formatTime, formatTimeFull, formatDateClockLabel,
} from '@/lib/utils/format-date'
import { isInFutureQueue } from '@/lib/utils/schedule-utils'
import { CustomerReceipt } from '@/components/CustomerReceipt'
import type { PackingLine } from '@/lib/orders/packing-view'
import { orderTicket, type AppliedDeal } from '@/lib/orders/ticket-model'
import { kitchenSlip, receiptSlip, refundSlip } from '@/lib/escpos'
import { RefundReceiptSlip } from '@/components/admin/refunds/RefundReceipt'
import { getPrinterWidth } from '@/lib/ops/printer-setting'
import { hasPickedPrinter } from '@/lib/bluetooth-printer'
import { claimRefundSlips } from '@/lib/refunds/claim-slips'
import type { RefundReceiptData } from '@/lib/refunds/refund-receipt'
import { getStoreSettings } from '@/lib/store-settings-client'
import { vatDisplay } from '@/lib/vat'
import { ALARM_PROFILES, incomingLoopAction, parseAlertCue, type AlertCue } from '@/lib/kitchen/alerts'
import {
  attachGestureUnlock, audioBannerVisible, fireCue, getAudioContext, unlockAudio, unlockAudioFromGesture,
} from '@/lib/kitchen/audio'
import { useOpsKeepAlive, type KeepAliveChannelSpec } from '@/lib/ops/use-ops-keep-alive'
import { LiveStatusBadge, LiveStatusBar } from '@/components/ops/LiveStatusBadge'
import { StartShiftToggle } from '@/components/ops/StartShiftToggle'
import { PrinterSetupButton, PrintFailures, useEpsonPrinter } from '@/components/ops/EpsonPrinter'
import { RejectVoucherModal } from '@/components/kitchen/RejectVoucherModal'
import { InstallAppControl } from '@/components/pwa/InstallAppControl'
import { PushToggleButton } from '@/components/pwa/PushToggleButton'

interface Extra { name: string; price: number; qty?: number; category?: string }

/** The three columns of the board. Below lg they are shown one at a time as tabs. */
type BoardPhase = 'incoming' | 'preparing' | 'ready'

interface OrderItem {
  id: string
  item_name: string | null
  quantity: number
  unit_price: number
  extras: Extra[]
  removals: string[]
  spicy_level?: string | null
  additions?: string[] | null
  notes: string | null
  /** Set on a deal's child lines; null on standalone items and legacy orders. */
  deal_id?: string | null
  deal_instance?: number | null
}

interface Order {
  id: string
  status: 'pending_approval' | 'preparing' | 'ready' | 'dispatched'
  total_amount: number
  created_at: string
  customer_name: string | null
  customer_phone: string | null
  delivery_address: string | null
  delivery_postcode: string | null
  customer_notes: string | null
  order_type?: 'delivery' | 'pickup'
  scheduled_for: string | null
  rejection_reason?: string | null
  has_voucher?: boolean
  /** The deals the order was sold, by name. Missing on older orders. */
  applied_deals?: AppliedDeal[] | null
  order_items: OrderItem[]
}

interface Driver {
  id: string
  name: string
  phone: string | null
  status: string
  active_orders: number
}

function elapsed(created_at: string) {
  const secs = Math.floor((Date.now() - new Date(created_at).getTime()) / 1000)
  if (secs < 60) return `${secs}s`
  const mins = Math.floor(secs / 60)
  if (mins < 60) return `${mins}m ${secs % 60}s`
  return `${Math.floor(mins / 60)}h ${mins % 60}m`
}

/** One grouped line inside a pack or the individual block. */
function PackingLineRow({ line }: { line: PackingLine }) {
  return (
    <li className="flex flex-col gap-0.5">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-sm font-semibold text-white leading-snug">
          <span className="text-brand-red font-black mr-2 tabular-nums">{line.quantity}×</span>
          {line.name}
        </span>
        <span className="text-xs text-white/40 tabular-nums shrink-0">£{line.lineTotal.toFixed(2)}</span>
      </div>
      {line.customisations.length > 0 && (
        <ul className="space-y-0.5">
          {line.customisations.map((c) => (
            <li
              key={c}
              className={`text-xs font-black uppercase tracking-wide ${c.startsWith('NO ') ? 'text-red-400' : 'text-emerald-400'}`}
            >
              {c.startsWith('NO ') ? c : `+ ${c.replace(/^\+\s*/, '')}`}
            </li>
          ))}
        </ul>
      )}
      {line.notes && (
        <p className="text-xs font-bold text-yellow-400 bg-yellow-400/10 px-2 py-1 rounded leading-snug">
          {line.notes}
        </p>
      )}
    </li>
  )
}

function OrderCard({
  order,
  onAction,
  actionLabel,
  actionStyle,
  updating,
  onReprintKitchen,
  onReprintCustomer,
  onSendBackToPrep,
  onAccept,
  onReject,
}: {
  order: Order
  onAction?: () => void
  actionLabel?: string
  actionStyle?: string
  updating: boolean
  onReprintKitchen: () => void
  onReprintCustomer: () => void
  onSendBackToPrep?: () => void
  onAccept?: () => void
  onReject?: () => void
}) {
  const [, setTick] = useState(0)
  useEffect(() => {
    const t = setInterval(() => setTick((n) => n + 1), 1000)
    return () => clearInterval(t)
  }, [])

  // Deal packs vs standalone items, grouped the same way everywhere this order is shown.
  const view = orderTicket(order)

  return (
    <div className="bg-[#1a1a1a] rounded-2xl border border-white/10 p-5 flex flex-col gap-4">
      {/* Header */}
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs text-white/40 font-mono uppercase tracking-widest mb-1">Order</p>
          <p className="font-mono font-bold text-white text-lg tracking-wider">
            #{order.id.slice(-6).toUpperCase()}
          </p>
          {order.order_type === 'pickup' ? (
            <span className="inline-block mt-1 text-[10px] font-black px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/30 uppercase tracking-wide">🛍️ Collection</span>
          ) : (
            <span className="inline-block mt-1 text-[10px] font-black px-2 py-0.5 rounded-full bg-sky-500/20 text-sky-300 border border-sky-500/30 uppercase tracking-wide">🚗 Delivery</span>
          )}
          {order.scheduled_for && (
            <span className="inline-block mt-1 text-[10px] font-black px-2 py-0.5 rounded-full bg-orange-500/20 text-orange-300 border border-orange-500/30 uppercase tracking-wide">
              ⏰ Due {formatTime(order.scheduled_for!)}
            </span>
          )}
          {order.status === 'pending_approval' && (
            <span className="inline-block mt-1 ml-1 text-[10px] font-black px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/30 uppercase tracking-wide">
              💳 Card authorised
            </span>
          )}
        </div>
        <div className="flex items-center gap-1.5 bg-white/5 rounded-lg px-3 py-1.5 text-xs text-white/50">
          <Clock size={12} />
          <span className="font-mono tabular-nums">{elapsed(order.created_at)}</span>
        </div>
      </div>

      {/* Customer info */}
      {(order.customer_name || order.customer_phone || order.delivery_address) && (
        <div className="space-y-1.5 border-t border-white/10 pt-3">
          {order.customer_name && (
            <div className="flex items-center gap-2 text-xs text-white/60">
              <User size={11} className="text-white/30 shrink-0" />
              <span className="font-semibold text-white/80">{order.customer_name}</span>
            </div>
          )}
          {order.customer_phone && (
            <div className="flex items-center gap-2 text-xs text-white/60">
              <Phone size={11} className="text-white/30 shrink-0" />
              <span>{order.customer_phone}</span>
            </div>
          )}
          {order.delivery_address && (
            <div className="flex items-start gap-2 text-xs text-white/60">
              <MapPin size={11} className="text-white/30 shrink-0 mt-0.5" />
              <span>{order.delivery_address}</span>
            </div>
          )}
        </div>
      )}

      {/* The order note always shows, even on an order with no other customer detail:
          it is the one instruction the kitchen must not miss. */}
      {order.customer_notes && (
        <div className={`pt-3 ${order.customer_name || order.customer_phone || order.delivery_address ? '' : 'border-t border-white/10'}`}>
          <div className="flex items-start gap-2 rounded-lg border border-amber-400/40 bg-amber-400/10 px-3 py-2 text-sm font-semibold leading-snug text-amber-200">
            <MessageSquare size={14} className="shrink-0 mt-0.5 text-amber-300" aria-hidden="true" />
            <span><span className="uppercase tracking-wide text-[10px] font-black text-amber-300 block">Customer note</span>{order.customer_notes}</span>
          </div>
        </div>
      )}

      {/* Items — each deal box with its contents, then standalone items, so the packer
          never mixes a standalone burger into a deal bucket. */}
      <div className="space-y-3 border-t border-white/10 pt-4">
        {view.packs.map((pack) => (
          <div key={`${pack.dealId}#${pack.instance ?? ''}`} className="rounded-lg border border-brand-red/50 bg-brand-red/5 px-2 py-2">
            <div className="flex items-baseline justify-between gap-2">
              <p className="min-w-0 break-words text-base font-black leading-snug text-white">
                <span className="mr-1.5 tabular-nums text-brand-red">{pack.quantity}×</span>
                {pack.name}
              </p>
              <span className="text-[11px] text-white/40 tabular-nums shrink-0">{pack.itemCount} items</span>
            </div>
            <ul className="mt-1.5 space-y-2 border-l-2 border-brand-red/40 pl-2.5">
              {pack.lines.map((line) => <PackingLineRow key={line.key} line={line} />)}
            </ul>
          </div>
        ))}

        {view.individuals.lines.length > 0 && (
          <div className="rounded-lg border border-white/15 bg-white/5 px-2 py-2">
            <p className="text-[11px] font-black uppercase tracking-widest text-white/70">Individual items</p>
            <ul className="mt-1.5 space-y-2 border-l-2 border-white/20 pl-2.5">
              {view.individuals.lines.map((line) => <PackingLineRow key={line.key} line={line} />)}
            </ul>
          </div>
        )}
      </div>

      {/* Total */}
      <div className="flex items-center justify-between border-t border-white/10 pt-3">
        <span className="text-xs text-white/40">Total</span>
        <span className="font-black text-white text-base">£{order.total_amount.toFixed(2)}</span>
      </div>

      {/* Primary action */}
      {onAction && actionLabel && actionStyle && (
        <button
          onClick={onAction}
          disabled={updating}
          className={`w-full py-4 rounded-xl font-black text-base tracking-wide transition-all disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2 ${actionStyle}`}
        >
          {updating ? (
            <RefreshCw size={18} className="animate-spin" />
          ) : actionLabel.startsWith('Dispatch') ? (
            <><Printer size={18} />{actionLabel}</>
          ) : (
            <><CheckCircle size={18} />{actionLabel}</>
          )}
        </button>
      )}

      {/* Send Back to Prep */}
      {onSendBackToPrep && (
        <button
          onClick={onSendBackToPrep}
          disabled={updating}
          className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 text-amber-400 text-sm font-black border border-amber-500/20 transition-colors disabled:opacity-50"
        >
          <AlertTriangle size={14} />
          ⚠️ Send Back to Prep
        </button>
      )}

      {/* Accept / Reject — only for an order whose card is authorised but not charged.
          Accept captures the money; Reject releases the hold. Both are irreversible,
          so the label says which way the money goes. */}
      {order.status === 'pending_approval' && (onAccept || onReject) && (
        <div className="flex gap-2">
          <button
            onClick={onReject}
            disabled={updating}
            className="flex-1 flex items-center justify-center gap-1.5 bg-red-500/20 hover:bg-red-500/30 text-red-300 rounded-lg py-2.5 text-sm font-black transition-colors disabled:opacity-40"
          >
            <X size={14} />
            Reject &amp; release
          </button>
          <button
            onClick={onAccept}
            disabled={updating}
            className="flex-1 flex items-center justify-center gap-1.5 bg-emerald-500 hover:bg-emerald-400 text-white rounded-lg py-2.5 text-sm font-black transition-colors shadow-lg shadow-emerald-900/40 disabled:opacity-40"
          >
            {updating ? <RefreshCw size={14} className="animate-spin" /> : <Check size={14} />}
            Accept &amp; charge
          </button>
        </div>
      )}

      {/* Reprint row */}
      <div className="flex gap-2 border-t border-white/10 pt-3">
        {order.status === 'preparing' && (
          <button
            onClick={onReprintKitchen}
            className="flex-1 flex items-center justify-center gap-1.5 bg-white/5 hover:bg-white/10 text-white/40 hover:text-white/70 rounded-lg py-1.5 text-xs font-semibold transition-colors"
          >
            <Printer size={11} />
            Reprint Kitchen
          </button>
        )}
        {order.status === 'ready' && (
          <button
            onClick={onReprintCustomer}
            className="flex-1 flex items-center justify-center gap-1.5 bg-white/5 hover:bg-white/10 text-white/40 hover:text-white/70 rounded-lg py-1.5 text-xs font-semibold transition-colors"
          >
            <Printer size={11} />
            Reprint Receipt
          </button>
        )}
        {order.status === 'dispatched' && (
          <>
            <button
              onClick={onReprintKitchen}
              className="flex-1 flex items-center justify-center gap-1.5 bg-white/5 hover:bg-white/10 text-white/40 hover:text-white/70 rounded-lg py-1.5 text-xs font-semibold transition-colors"
            >
              <Printer size={11} />
              Kitchen
            </button>
            <button
              onClick={onReprintCustomer}
              className="flex-1 flex items-center justify-center gap-1.5 bg-white/5 hover:bg-white/10 text-white/40 hover:text-white/70 rounded-lg py-1.5 text-xs font-semibold transition-colors"
            >
              <Printer size={11} />
              Receipt
            </button>
          </>
        )}
      </div>
    </div>
  )
}

/**
 * One board column. Used by the three-column desktop board and, one at a time, by the
 * phone/portrait-tablet tab switcher, so both layouts share exactly the same cards.
 */
function BoardColumn({
  phase, tone, count, loading, emptyText, children, headerAction,
}: {
  phase: BoardPhase
  tone: 'amber' | 'crimson' | 'green'
  count: number
  loading: boolean
  emptyText: string
  children: React.ReactNode
  headerAction?: React.ReactNode
}) {
  const toneClass = {
    amber: { bar: 'border-amber-500/30 bg-amber-500/10', badge: 'bg-amber-500 text-black' },
    crimson: { bar: 'border-brand-red/30 bg-brand-red/5', badge: 'bg-brand-red text-white' },
    green: { bar: 'border-emerald-500/30 bg-emerald-500/5', badge: 'bg-emerald-500 text-white' },
  }[tone]

  return (
    <div data-phase={phase} className="flex flex-col border-r border-white/10 overflow-hidden min-h-0 min-w-0">
      {/* From lg this header names the column. Below lg the tab switcher directly above it
          already says Incoming / Preparing / Ready with the same count, so the strip is
          visually redundant and is hidden (sr-only keeps the column's accessible name). */}
      <div className={`sr-only lg:not-sr-only lg:flex items-center gap-3 px-4 sm:px-6 py-3 sm:py-4 border-b shrink-0 ${toneClass.bar}`}>
        <span className="w-3 h-3 rounded-full shrink-0" aria-hidden="true" />
        <h2 id={`board-heading-${phase}`} className="font-black text-white text-sm uppercase tracking-widest">{PHASE_LABELS[phase]}</h2>
        <span className={`ml-auto text-xs font-black w-6 h-6 shrink-0 rounded-full flex items-center justify-center ${toneClass.badge}`}>
          {count}
        </span>
        {headerAction}
      </div>
      <div className="flex-1 overflow-y-auto p-4 space-y-3">
        {loading ? (
          <p className="text-white/30 text-sm text-center pt-12">Loading…</p>
        ) : count === 0 ? (
          <p className="text-white/20 text-sm text-center pt-12">{emptyText}</p>
        ) : (
          children
        )}
      </div>
    </div>
  )
}

const PHASE_LABELS: Record<BoardPhase, string> = { incoming: 'Incoming', preparing: 'Preparing', ready: 'Ready' }

// ── Receipt components ────────────────────────────────────────────────────────

function TicketLine({ line }: { line: PackingLine }) {
  return (
    <div className="mb-2 pl-2">
      <div className="flex justify-between font-bold text-sm">
        <span>{line.quantity}x {line.name}</span>
        <span>£{line.lineTotal.toFixed(2)}</span>
      </div>
      {/* Every removal printed as its own bold tag, every addition as its own line: a
          customised unit inside a deal is easy to miss on a busy pass. */}
      {line.removals.map((r) => (
        <div key={r} className="text-xs font-black uppercase tracking-wide">*** {r}</div>
      ))}
      {line.customisations.filter((c) => !c.startsWith('NO ')).map((c) => (
        <div key={c} className="text-xs font-semibold">{c}</div>
      ))}
      {line.notes && (
        <div className="text-xs font-black uppercase tracking-wide border border-black px-1 mt-0.5">
          !! {line.notes}
        </div>
      )}
    </div>
  )
}

function KitchenTicket({ order }: { order: Order }) {
  // The same model the customer receipt prints from: each deal box with its contents and
  // customisations, then standalone items with identical rows merged.
  const view = orderTicket(order)
  return (
    <div className="receipt-print hidden print:block w-[80mm] text-black bg-white font-mono text-sm p-2">
      <div className="text-center font-black text-base tracking-widest uppercase border-b border-black pb-2 mb-2">
        New Chicken Time
      </div>
      <div className="text-center text-xs tracking-widest uppercase mb-3">
        *** Kitchen Ticket ***
      </div>
      <div className="flex justify-between text-xs mb-1">
        <span className="font-bold">Order</span>
        <span className="font-black">#{order.id.slice(-6).toUpperCase()}</span>
      </div>
      <div className="flex justify-between text-xs mb-1">
        <span className="font-bold">Time</span>
        <span>{formatTime(order.created_at)}</span>
      </div>
      {order.customer_name && (
        <div className="flex justify-between text-xs mb-1">
          <span className="font-bold">Customer</span>
          <span>{order.customer_name}</span>
        </div>
      )}
      {order.delivery_address && (
        <div className="text-xs mb-1">
          <span className="font-bold">Address: </span>
          <span>{order.delivery_address}</span>
        </div>
      )}
      {order.customer_phone && (
        <div className="flex justify-between text-xs mb-3">
          <span className="font-bold">Phone</span>
          <span>{order.customer_phone}</span>
        </div>
      )}
      {!order.customer_phone && <div className="mb-3" />}
      <div className="border-t border-dashed border-black pt-2 mb-2">
        {view.packs.map((pack) => (
          <div key={`${pack.dealId}#${pack.instance ?? ''}`} className="border-2 border-black p-1.5 mb-2">
            <div className="flex justify-between font-black text-xs uppercase tracking-widest">
              <span>[DEAL] {pack.quantity}x {pack.name}</span>
              <span className="tabular-nums">{pack.itemCount} items</span>
            </div>
            <div className="border-t border-dashed border-black mt-1 pt-1">
              {pack.lines.map((line) => <TicketLine key={line.key} line={line} />)}
            </div>
          </div>
        ))}

        {view.individuals.lines.length > 0 && (
          <div className="border-2 border-black p-1.5 mb-2">
            <div className="font-black text-xs uppercase tracking-widest">[INDIVIDUAL ITEMS]</div>
            <div className="border-t border-dashed border-black mt-1 pt-1">
              {view.individuals.lines.map((line) => <TicketLine key={line.key} line={line} />)}
            </div>
          </div>
        )}

        {view.customerNotes && (
          <div className="border-2 border-black p-1.5 mb-2 text-xs font-black uppercase tracking-wide">
            !! CUSTOMER NOTE: {view.customerNotes}
          </div>
        )}
      </div>
      <div className="border-t border-dashed border-black pt-2 flex justify-between font-black text-sm mb-3">
        <span>TOTAL</span>
        <span>£{order.total_amount.toFixed(2)}</span>
      </div>
      <div className="border-t border-black pt-2 text-center text-xs text-gray-500">
        Printed {formatTimeFull(new Date())}
      </div>
    </div>
  )
}

// ── Dashboard ─────────────────────────────────────────────────────────────────

export default function KitchenDashboard() {
  const router = useRouter()
  const { can, email } = usePermissions()
  // Inside /ops the board tabs switch boards; links out would leave the installed app.
  const pathname = usePathname()
  const navLinks = boardNavLinks('kitchen', pathname)

  const [orders, setOrders] = useState<Order[]>([])
  const [loading, setLoading] = useState(true)
  const [updating, setUpdating] = useState<string | null>(null)
  const [searchQuery, setSearchQuery] = useState('')

  // Manual acceptance: the toggle lives in the header and persists to store_settings.
  const [autoAccept, setAutoAccept] = useState<boolean | null>(null)
  const [toggleBusy, setToggleBusy] = useState(false)
  const [toggleError, setToggleError] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  // Phone-only overflow menu in the header (Dispatch / Admin / Sign Out).
  const [menuOpen, setMenuOpen] = useState(false)

  // Driver dispatch modal
  const [driverModalOrder, setDriverModalOrder] = useState<Order | null>(null)
  // Only an order with a voucher stops to ask: rejecting any other stays one tap.
  const [rejectOrder, setRejectOrder] = useState<Order | null>(null)
  const [availableDrivers, setAvailableDrivers] = useState<Driver[]>([])
  const [driversLoading, setDriversLoading] = useState(false)

  // Print
  const [now, setNow] = useState(new Date())
  const [mounted, setMounted] = useState(false)
  // Sound defaults ON. Browsers refuse to play audio until a gesture, so the pill shows
  // "Sound On" from the start and the shared AudioContext is unlocked by the first
  // pointer or key interaction anywhere on the page.
  const [alertsOn, setAlertsOn] = useState(true)
  const [printOrder, setPrintOrder] = useState<Order | null>(null)
  const [printMode, setPrintMode] = useState<'kitchen' | 'customer' | null>(null)
  const alertsOnRef = useRef(true)
  const [printRefund, setPrintRefund] = useState<RefundReceiptData | null>(null)
  const printer = useEpsonPrinter()
  const { print } = printer

  async function handleSignOut() {
    await supabase.auth.signOut()
    router.push(signInTo(pathname))
  }

  // The shared, module-level AudioContext — not one per mount. Coming back from the
  // dispatch board reuses the context that is already running there, so the alarm rings
  // on arrival instead of waiting for an Alerts Off/On toggle. The global listeners keep
  // it unlocked from any click, key or touch, and nudge it back when the tab is shown.
  useEffect(() => attachGestureUnlock(), [])

  const loopTimerRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const incomingLoopingRef = useRef(false)

  function toggleAudio() {
    const next = !alertsOnRef.current
    alertsOnRef.current = next
    setAlertsOn(next)
    // Turning sound back on is a gesture: use it to make sure the shared context runs.
    if (next) unlockAudioFromGesture()
  }

  // Fires a cue now, through the shared context. False when audio cannot play.
  function fire(cue: AlertCue): boolean {
    return fireCue(cue)
  }

  // The repeating INCOMING alarm: starts when the first order is waiting, keeps ringing
  // every few seconds, and stops the instant the last one is accepted, rejected or muted.
  const stopIncomingLoop = useCallback(() => {
    if (loopTimerRef.current) clearInterval(loopTimerRef.current)
    loopTimerRef.current = null
    incomingLoopingRef.current = false
  }, [])

  // Any unmount takes the interval with it, so nothing is left playing to an empty screen.
  useEffect(() => stopIncomingLoop, [stopIncomingLoop])

  useEffect(() => {
    // `mounted` gates the clock so the server and client render the same text;
    // it is derived state, so it is set on mount rather than during render.
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one-time hydration guard
    setMounted(true)
    const t = setInterval(() => setNow(new Date()), 1000)
    return () => clearInterval(t)
  }, [])

  useEffect(() => {
    if (!printRefund && (!printMode || !printOrder)) return
    const timer = setTimeout(() => {
      window.print()
      const reset = () => {
        setPrintMode(null)
        setPrintOrder(null)
        setPrintRefund(null)
        window.removeEventListener('afterprint', reset)
      }
      window.addEventListener('afterprint', reset)
    }, 50)
    return () => clearTimeout(timer)
  }, [printMode, printOrder, printRefund])

  const fetchOrders = useCallback(async () => {
    const res = await fetch('/api/kitchen/orders')
    // Throw on a failed response rather than rendering an empty board: the keep-alive
    // turns this into "Reconnecting" instead of a silently blank kitchen.
    if (!res.ok) throw new Error(`kitchen orders: ${res.status}`)
    const data = await res.json()
    setOrders(data ?? [])
    setLoading(false)
  }, [])

  /**
   * Prints refunds nobody has printed yet, wherever they were made: this tablet, an office
   * computer or Stripe. Only on a device with the Epson, which is the one that can.
   */
  const printRefunds = useCallback(async () => {
    if (getPrinterWidth() === null) return
    // In a background tab with no printer connected, a failed slip would go unseen: leave it
    // for the screen in front.
    if (document.hidden && !hasPickedPrinter()) return
    try {
      for (const slip of await claimRefundSlips()) {
        print({
          label: `Refund receipt ${slip.orderRef}`,
          slip: (width) => refundSlip(slip, { width }),
          browserPrint: () => setPrintRefund(slip),
        })
      }
    } catch (err) {
      console.error('[kitchen] refund slips', err) // the next refresh asks again
    }
  }, [print])

  const syncBoard = useCallback(async () => {
    void printRefunds()
    await fetchOrders()
  }, [fetchOrders, printRefunds])

  const fetchAutoAccept = useCallback(async () => {
    try {
      const res = await fetch('/api/kitchen/settings')
      if (!res.ok) return
      const data = await res.json()
      setAutoAccept(Boolean(data.auto_accept_orders))
    } catch {
      setAutoAccept(null)
    }
  }, [])

  async function toggleAutoAccept() {
    if (autoAccept === null || toggleBusy) return
    const next = !autoAccept
    setToggleBusy(true)
    setToggleError(null)
    try {
      const res = await fetch('/api/kitchen/settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ auto_accept_orders: next }),
      })
      const data = await res.json().catch(() => null)
      if (!res.ok) {
        setToggleError(data?.error ?? 'Could not save')
        return
      }
      setAutoAccept(Boolean(data.auto_accept_orders))
    } catch {
      setToggleError('Could not reach the server')
    } finally {
      setToggleBusy(false)
    }
  }

  async function decideAccept(id: string) {
    setUpdating(id)
    setActionError(null)
    try {
      const res = await fetch(`/api/kitchen/orders/${id}/accept`, { method: 'POST' })
      const data = await res.json().catch(() => null)
      if (!res.ok) {
        // The card may have expired, or Stripe may be unreachable: say so plainly
        // instead of leaving the card looking accepted.
        setActionError(data?.error ?? 'Could not accept this order')
        return
      }
      await fetchOrders()
    } finally {
      setUpdating(null)
    }
  }

  async function decideReject(id: string, reinstateVoucher?: boolean) {
    setRejectOrder(null)
    setUpdating(id)
    setActionError(null)
    try {
      const res = await fetch(`/api/kitchen/orders/${id}/reject`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        // Undefined is dropped from the JSON: an order without a voucher sends what it always did.
        body: JSON.stringify({ reinstate_voucher: reinstateVoucher }),
      })
      const data = await res.json().catch(() => null)
      if (!res.ok) {
        setActionError(data?.error ?? 'Could not reject this order')
        return
      }
      await fetchOrders()
    } finally {
      setUpdating(null)
    }
  }

  // Initial load and the realtime subscription are separate effects: the rule
  // against setState in an effect body is about the synchronous path, and the
  // subscription's setState calls only ever run from callbacks.
  useEffect(() => {
    // Both fetches are async: setState only runs after the await, never in this body.
    // eslint-disable-next-line react-hooks/set-state-in-effect -- async fetch, not a synchronous setState
    void fetchOrders()
    void fetchAutoAccept()
  }, [fetchOrders, fetchAutoAccept])

  // ── Live sync ─────────────────────────────────────────────────────────────
  // The board must stay correct for a whole shift: a socket that drops while the
  // tablet sleeps, or a phone coming back from Maps, has to catch up on its own.
  // `useOpsKeepAlive` owns the reconnect, the safety-net poll, the wake lock and the
  // token recovery; the alarm rules below are unchanged.

  /**
   * One order row changed, as delivered by Realtime. Identical rule to the previous
   * inline handler, so the sounds, the refetch and the local state patches behave the
   * same. Polls go through `fetchOrders` instead, which is deliberately sound-free.
   */
  const handleOrderChange = useCallback((payload: { new: unknown }) => {
    const updated = payload.new as { id: string; status: string; scheduled_for?: string | null; refund_status?: string | null }
    if (updated.refund_status) void printRefunds()
    const cue = parseAlertCue(updated.status)
    if (cue === 'incoming') {
      // The repeating loop owns this sound. Refetching is what feeds the queue the
      // loop reads, so accepting or rejecting the last order silences it at once.
      fetchOrders()
    } else if (cue === 'preparing') {
      // A short, distinct chime, once: this order is in the kitchen, no decision
      // needed. Future-scheduled orders wait for their slot before chiming.
      if (!isInFutureQueue(updated.scheduled_for ?? null, new Date())) {
        if (alertsOnRef.current) fire('preparing')
      }
      fetchOrders()
    } else if (updated.status === 'ready') {
      setOrders((prev) =>
        prev.map((o) => o.id === updated.id ? { ...o, status: 'ready' as const } : o),
      )
    } else if (updated.status === 'dispatched') {
      setOrders((prev) =>
        prev.map((o) => o.id === updated.id ? { ...o, status: 'dispatched' as const } : o),
      )
    } else {
      setOrders((prev) => prev.filter((o) => o.id !== updated.id))
    }
  }, [fetchOrders, printRefunds])

  const kitchenChannel: KeepAliveChannelSpec = useMemo(() => ({
    name: 'kitchen-orders',
    create: () => supabase
      .channel('kitchen-orders')
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'orders' },
        (payload) => handleOrderChange(payload as unknown as { new: unknown }),
      ),
  }), [handleOrderChange])

  const live = useOpsKeepAlive(syncBoard, { channel: kitchenChannel })

  async function updateStatus(id: string, status: 'ready' | 'dispatched' | 'delivered') {
    setUpdating(id)
    await fetch(`/api/kitchen/orders/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status }),
    })
    setUpdating(null)
  }

  async function sendBackToPrep(id: string) {
    setUpdating(id)
    await fetch(`/api/kitchen/orders/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'preparing', driver_id: null, delivery_status: null }),
    })
    setUpdating(null)
    fetchOrders()
  }

  async function openDriverModal(order: Order) {
    setDriverModalOrder(order)
    setDriversLoading(true)
    const res = await fetch('/api/drivers')
    if (res.ok) setAvailableDrivers(await res.json())
    setDriversLoading(false)
  }

  async function handleDispatch(driver: Driver) {
    if (!driverModalOrder) return
    const order = driverModalOrder
    setDriverModalOrder(null)
    setUpdating(order.id)
    await fetch(`/api/kitchen/orders/${order.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        status: 'dispatched',
        driver_id: driver.id,
        delivery_status: 'out_for_delivery',
      }),
    })
    setUpdating(null)
    printOrderSlip(order, 'customer')
  }

  /** To the Epson when this device has one set up, otherwise the browser's print window. */
  function printOrderSlip(order: Order, mode: 'kitchen' | 'customer') {
    printer.print({
      label: `${mode === 'kitchen' ? 'Kitchen ticket' : 'Receipt'} #${order.id.slice(-6).toUpperCase()}`,
      slip: async (width) => {
        if (mode === 'kitchen') return kitchenSlip(order, { width })
        const store = await getStoreSettings()
        return receiptSlip(order, { width, phone: store?.contact_phone, vat: vatDisplay(store) })
      },
      browserPrint: () => {
        setPrintOrder(order)
        setPrintMode(mode)
      },
    })
  }

  const sq = searchQuery.trim().toLowerCase()
  const incoming = orders.filter(
    (o) => o.status === 'pending_approval' && (!sq || o.id.toLowerCase().includes(sq)),
  )
  const futureOrders = orders.filter(
    (o) => o.status === 'preparing' && isInFutureQueue(o.scheduled_for, now) && (!sq || o.id.toLowerCase().includes(sq)),
  )
  const preparing = orders.filter(
    (o) => o.status === 'preparing' && !isInFutureQueue(o.scheduled_for, now) && (!sq || o.id.toLowerCase().includes(sq)),
  )
  const ready = orders.filter((o) => o.status === 'ready' && (!sq || o.id.toLowerCase().includes(sq)))

  // Which column a phone or portrait tablet shows. The three-column board only works from
  // lg; below it the columns are ~125px wide and every ticket is crushed.
  const [boardPhase, setBoardPhase] = useState<BoardPhase>('incoming')

  // The whole queue, not the search-filtered view: a search must never silence the alarm
  // while an order is still waiting to be accepted.
  const waitingCount = orders.filter((o) => o.status === 'pending_approval').length

  // The board phase follows the tapped tab, always. A tab is only shown when its column can
  // exist (Incoming is hidden while Auto-Accept is ON), so a tap on an empty column must
  // still switch to it — that is how a kitchen checks "is anything Ready yet?". Earlier this
  // rewrote the choice to Preparing whenever the tapped column was empty or Auto-Accept was
  // on, which made the Incoming and Ready tabs look dead on a phone.
  const activePhase: BoardPhase =
    boardPhase === 'incoming' && autoAccept !== false ? 'preparing' : boardPhase

  // "Audio paused by the browser — click anywhere to activate alarm". Only shown on a
  // truly cold load where no gesture has unlocked the shared context yet; the first click
  // anywhere dismisses it and the alarm rings on that click.
  const [audioBlocked, setAudioBlocked] = useState(false)
  useEffect(() => {
    if (!mounted) return
    // Read once per mount/queue change; not a render-time side effect.
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reads the live AudioContext state
    setAudioBlocked(audioBannerVisible(alertsOn) && waitingCount > 0)
  }, [mounted, alertsOn, waitingCount])

  // Keeps the repeating incoming alarm in step with the queue and the mute toggle, and
  // re-arms it on every mount (which includes navigating back from the dispatch board).
  // Starting rings at once then every repeatMs; stopping clears the interval immediately,
  // so accepting or rejecting the last order silences the room on the next tick.
  useEffect(() => {
    // A returning operator already has a running context: use it now, so the first ring
    // is heard on arrival rather than after the next interval.
    if (waitingCount > 0 && alertsOn) unlockAudio()
    const action = incomingLoopAction({
      ordersWaiting: waitingCount,
      alertsOn,
      looping: incomingLoopingRef.current,
    })
    if (action === 'stop') {
      stopIncomingLoop()
      return
    }
    if (action !== 'start') {
      // Already looping on a fresh mount: ring immediately so a return is audible.
      if (action === 'keep' && getAudioContext()?.state === 'running') fire('incoming')
      return
    }
    const ring = () => {
      // Audio can stay locked until a gesture; keep the loop scheduled so the first
      // time it can play, it does, without the cadence drifting.
      fire('incoming')
    }
    ring()
    incomingLoopingRef.current = true
    loopTimerRef.current = setInterval(ring, ALARM_PROFILES.incoming.repeatMs ?? 4500)
  }, [waitingCount, alertsOn, stopIncomingLoop])

  // Coming back to the tab: the browser may have suspended the context while hidden.
  useEffect(() => {
    function onVisible() {
      if (document.visibilityState !== 'visible') return
      unlockAudio()
      setAudioBlocked(audioBannerVisible(alertsOnRef.current) && waitingCount > 0)
    }
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('focus', onVisible)
    return () => {
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('focus', onVisible)
    }
  }, [waitingCount])

  // The banner is cleared by the very click it invites, and that click is also the
  // gesture that unlocks audio. resume() resolves a tick later, so re-read the state
  // after it rather than in the click handler itself.
  useEffect(() => {
    if (!audioBlocked) return
    function clear() {
      unlockAudioFromGesture()
      window.setTimeout(() => setAudioBlocked(audioBannerVisible(alertsOnRef.current) && waitingCount > 0), 120)
    }
    window.addEventListener('pointerup', clear, { capture: true, once: true })
    window.addEventListener('keydown', clear, { capture: true, once: true })
    return () => {
      window.removeEventListener('pointerup', clear, { capture: true })
      window.removeEventListener('keydown', clear, { capture: true })
    }
  }, [audioBlocked, waitingCount])

  return (
    <div className="fixed inset-0 z-[200] bg-[#0d0d0d] overflow-hidden flex flex-col">

      <div className="contents print:hidden">

        {/* Top bar — three tiers, so nothing is clipped at any width:
            xl+: brand | signed-in | actions | clock on one row.
            lg–xl: brand | clock on row 1, actions on row 2.
            below lg: brand | clock | overflow menu on row 1, alerts + auto-accept + tabs on row 2. */}
        <header className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 px-3 sm:px-6 py-2.5 sm:py-4 border-b border-white/10 bg-[#111] shrink-0">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <div className="w-9 h-9 bg-brand-red rounded-xl flex items-center justify-center shrink-0">
              <ChefHat size={20} className="text-white" />
            </div>
            <div className="min-w-0">
              <p className="font-black text-white text-sm sm:text-base leading-none truncate">Kitchen Display</p>
              <p className="text-[10px] sm:text-xs text-white/40 mt-0.5 truncate">New Chicken Time</p>
            </div>
          </div>

          {/* Clock: moves up into row 1 below lg, sits last on the single xl row. */}
          <div className="order-last lg:order-none ml-auto lg:ml-0 text-right shrink-0">
            <p className="font-mono font-bold text-white text-base sm:text-xl tabular-nums leading-none">
              {mounted ? formatTimeFull(now) : ''}
            </p>
            <p className="text-[10px] sm:text-xs text-white/40 font-mono leading-none mt-0.5">
              {mounted ? formatDateClockLabel(now) : ''}
            </p>
          </div>

          {/* Phones only: the secondary links live behind one 44px menu button. */}
          <div className="relative lg:hidden flex-1 min-w-0 flex items-center justify-end gap-1">
            <button
              onClick={() => setMenuOpen((v) => !v)}
              aria-label="More actions"
              aria-expanded={menuOpen}
              aria-haspopup="menu"
              className="h-11 w-11 flex items-center justify-center rounded-lg bg-white/10 text-white/70 hover:bg-white/20 hover:text-white transition-colors"
            >
              <MoreHorizontal size={18} />
            </button>
            {menuOpen && (
              <>
                <div className="fixed inset-0 z-40" onClick={() => setMenuOpen(false)} aria-hidden="true" />
                <div role="menu" className="absolute right-0 top-10 z-50 w-52 rounded-xl border border-white/15 bg-[#1a1a1a] shadow-2xl p-1.5 space-y-0.5">
                  {mounted && navLinks.includes('dispatch') && can('DispatchController') && (
                    <Link href="/admin/dispatch" role="menuitem" onClick={() => setMenuOpen(false)}
                      className="flex items-center gap-2 px-3 py-2.5 rounded-lg text-sm font-bold text-sky-400 hover:bg-sky-500/20 transition-colors">
                      <Truck size={14} /> Dispatch Board
                    </Link>
                  )}
                  {navLinks.includes('admin') && (
                    <Link href="/admin/redirect" role="menuitem" onClick={() => setMenuOpen(false)}
                      className="flex items-center gap-2 px-3 py-2.5 rounded-lg text-sm font-bold text-white/70 hover:bg-white/10 transition-colors">
                      <ArrowLeft size={14} /> Admin
                    </Link>
                  )}
                  <button role="menuitem" onClick={handleSignOut}
                    className="w-full flex items-center gap-2 px-3 py-2.5 rounded-lg text-sm font-bold text-red-400 hover:bg-brand-red hover:text-white transition-colors">
                    <LogOut size={14} /> Sign Out
                  </button>
                </div>
              </>
            )}
          </div>
          {/* Secondary actions: inline from lg up only. */}
          <div className="hidden lg:flex items-center gap-2 xl:gap-3 min-w-0">
            {email && (
              <div className="text-right hidden xl:block">
                <p className="text-[10px] text-white/30 leading-none">Signed in</p>
                <p className="text-xs text-white/60 font-medium leading-tight mt-0.5 max-w-[140px] truncate">{email}</p>
              </div>
            )}
            {mounted && navLinks.includes('dispatch') && can('DispatchController') && (
              <Link
                href="/admin/dispatch"
                className="flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-bold bg-sky-500/20 text-sky-400 hover:bg-sky-500/30 transition-colors whitespace-nowrap"
              >
                <Truck size={13} />
                Dispatch Board
              </Link>
            )}

            {navLinks.includes('admin') && (
              <Link
                href="/admin/redirect"
                className="flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-bold bg-white/10 text-white/60 hover:bg-white/20 hover:text-white transition-colors whitespace-nowrap"
              >
                <ArrowLeft size={13} />
                Admin
              </Link>
            )}

            <button
              onClick={handleSignOut}
              className="flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-bold bg-brand-red/20 text-red-400 hover:bg-brand-red hover:text-white transition-colors whitespace-nowrap"
            >
              <LogOut size={13} />
              Sign Out
            </button>
          </div>

          {/* Live controls: own row below lg so the state pills never squish. */}
          <div className="flex flex-wrap items-center gap-1.5 sm:gap-3 w-full lg:flex-1 lg:w-auto order-last lg:order-none shrink-0">
            <LiveStatusBadge status={live.status} lastSyncedAt={live.lastSyncedAt} />
            <StartShiftToggle />
            <InstallAppControl appName="CT Kitchen" compact />
            <PushToggleButton role="kitchen" />
            <PrinterSetupButton printer={printer} />
            <button
              onClick={toggleAudio}
              className={`flex items-center gap-1.5 sm:gap-2 px-2.5 sm:px-3 py-2 rounded-lg text-xs font-bold transition-colors whitespace-nowrap ${alertsOn
                ? 'bg-emerald-500/20 text-emerald-400 hover:bg-emerald-500/30'
                : 'bg-white/10 text-white/40 hover:bg-white/20 hover:text-white/70'
                }`}
              title={alertsOn ? 'Mute sound' : 'Turn sound on'}
              aria-pressed={alertsOn}
            >
              {alertsOn ? <Volume2 size={14} /> : <VolumeX size={14} />}
              {alertsOn ? 'Sound On' : 'Sound Off'}
            </button>

            {/* Auto-accept: ON captures at checkout and orders arrive in Preparing.
                OFF authorises the card instead, and every order waits in Incoming. */}
            <div className="flex flex-col items-end">
              <button
                onClick={toggleAutoAccept}
                disabled={autoAccept === null || toggleBusy}
                role="switch"
                aria-checked={autoAccept === true}
                aria-label="Auto-accept orders"
                title={
                  autoAccept
                    ? 'Orders are charged and sent straight to Preparing'
                    : 'Orders are authorised only and wait in Incoming for Accept or Reject'
                }
                className={`flex items-center gap-1.5 sm:gap-2 px-2.5 sm:px-3 py-2 rounded-lg text-xs font-bold transition-colors disabled:opacity-50 whitespace-nowrap ${autoAccept
                  ? 'bg-emerald-500/20 text-emerald-400 hover:bg-emerald-500/30'
                  : 'bg-amber-500/20 text-amber-300 hover:bg-amber-500/30'
                  }`}
              >
                {autoAccept === null ? <RefreshCw size={14} className="animate-spin" /> : <CheckCircle size={14} />}
                Auto-Accept: {autoAccept === null ? '…' : autoAccept ? 'ON' : 'OFF'}
              </button>
              {toggleError && <p className="mt-1 text-[10px] text-red-400">{toggleError}</p>}
            </div>
          </div>
        </header>

        {/* A dead network or an expired session must never look like a quiet kitchen. */}
        <LiveStatusBar status={live.status} sessionExpired={live.sessionExpired} />

        <PrintFailures printer={printer} />

        {/* Cold-load only: the browser is holding audio suspended, so say so and let the
            first click anywhere start the alarm. It is not the operator's fault and it is
            not the mute toggle, so it must not look like one. */}
        {audioBlocked && (
          <div className="px-6 py-2 border-b border-amber-400/30 bg-amber-400/10 shrink-0">
            <p className="text-xs font-bold text-amber-200">
              🔊 Audio paused by the browser — click anywhere to activate the alarm
            </p>
          </div>
        )}

        {/* Search bar */}
        <div className="px-6 py-2.5 border-b border-white/10 bg-[#111] shrink-0 flex items-center gap-3">
          <Search size={14} className="text-white/30 shrink-0" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search by order ID…"
            className="flex-1 bg-transparent text-sm text-white placeholder-white/20 focus:outline-none font-mono"
          />
          {searchQuery && (
            <button onClick={() => setSearchQuery('')} className="text-white/30 hover:text-white/60 text-xs font-bold transition-colors">
              ✕
            </button>
          )}
        </div>

        {/* Future Orders holding queue */}
        {futureOrders.length > 0 && (
          <div className="shrink-0 border-b border-orange-500/30 bg-orange-500/5">
            <div className="flex items-center gap-3 px-6 py-3">
              <span className="text-orange-400 text-sm">⏰</span>
              <h2 className="font-black text-orange-300 text-sm uppercase tracking-widest">
                Future Orders (Scheduled)
              </h2>
              <span className="bg-orange-500/20 text-orange-300 text-xs font-black w-6 h-6 rounded-full flex items-center justify-center border border-orange-500/30">
                {futureOrders.length}
              </span>
              <span className="ml-2 text-xs text-orange-400/60 font-medium">
                Drops to Preparing 30 min before due time
              </span>
            </div>
            <div className="flex gap-3 px-6 pb-3 overflow-x-auto">
              {futureOrders.map((order) => (
                <div
                  key={order.id}
                  className="shrink-0 w-56 bg-[#1a1a1a] rounded-xl border border-orange-500/20 p-4 flex flex-col gap-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-xs text-white/40 font-mono uppercase tracking-widest">Order</p>
                      <p className="font-mono font-bold text-white text-sm tracking-wider">
                        #{order.id.slice(-6).toUpperCase()}
                      </p>
                    </div>
                    <span className="shrink-0 text-[11px] font-black px-2 py-1 rounded-lg bg-orange-500/20 text-orange-300 border border-orange-500/30 whitespace-nowrap">
                      ⏰ {order.scheduled_for ? formatTime(order.scheduled_for!) : ''}
                    </span>
                  </div>
                  {order.customer_name && (
                    <p className="text-xs text-white/60 truncate">{order.customer_name}</p>
                  )}
                  <ul className="space-y-1">
                    {order.order_items.slice(0, 3).map((item) => (
                      <li key={item.id} className="text-xs text-white/50">
                        <span className="text-brand-red font-bold">{item.quantity}×</span>{' '}
                        {item.item_name ?? 'Item'}
                      </li>
                    ))}
                    {order.order_items.length > 3 && (
                      <li className="text-xs text-white/30">+{order.order_items.length - 3} more</li>
                    )}
                  </ul>
                  <div className="flex items-center justify-between text-xs text-white/30 border-t border-white/10 pt-2 mt-1">
                    <span>{order.order_type === 'pickup' ? '🛍️ Collection' : '🚗 Delivery'}</span>
                    <span className="font-semibold">£{order.total_amount.toFixed(2)}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Phase switcher — phones and portrait tablets only. One full-width column at a
            time instead of three 125px slivers. Hidden once the real 3-column board fits.
            Each tab names its column in full (with the live count) because the column
            header below is hidden at these widths. */}
        <div role="tablist" aria-label="Kitchen board" className="lg:hidden shrink-0 flex border-b border-white/10 bg-[#111]">
          {(['incoming', 'preparing', 'ready'] as const).map((phase) => {
            if (phase === 'incoming' && autoAccept !== false) return null
            const count = phase === 'incoming' ? incoming.length : phase === 'preparing' ? preparing.length : ready.length
            const dot = phase === 'incoming' ? 'bg-amber-400' : phase === 'preparing' ? 'bg-brand-red' : 'bg-emerald-400'
            const selected = activePhase === phase
            return (
              <button
                key={phase}
                type="button"
                role="tab"
                id={`board-tab-${phase}`}
                aria-controls={`board-panel-${phase}`}
                aria-selected={selected}
                onClick={() => setBoardPhase(phase)}
                className={`flex-1 min-h-[44px] flex items-center justify-center gap-1.5 sm:gap-2 px-1.5 sm:px-3 py-2.5 text-xs sm:text-sm font-black uppercase tracking-wide transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-red ${selected
                  ? 'text-white bg-white/5 border-b-2 border-brand-red'
                  : 'text-white/45 border-b-2 border-transparent hover:text-white/75 hover:bg-white/5'
                  }`}
              >
                <span className={`w-2 h-2 sm:w-2.5 sm:h-2.5 rounded-full shrink-0 ${selected ? dot : 'bg-white/25'}`} aria-hidden="true" />
                <span className="truncate">{PHASE_LABELS[phase]}</span>
                <span className={`min-w-5 h-5 px-1 rounded-full text-[10px] font-black flex items-center justify-center tabular-nums shrink-0 ${selected ? 'bg-white/15 text-white' : 'bg-white/10 text-white/50'}`}>
                  {count}
                </span>
              </button>
            )
          })}
        </div>

        {/* The board. lg+: the exact three-column grid; below lg: the one column picked by
            the switcher, full width. An empty column must still take its share of the
            width, so every branch is `lg:flex lg:flex-1` — never display(none) at lg
            (a flex/grid item collapses when its flex-basis is 0). */}
        <div className="flex-1 min-h-0 grid gap-0 overflow-hidden lg:grid-cols-3">

          {/* Incoming only exists while Auto-Accept is OFF: with it on there is nothing to
              decide, and an empty column would be noise. Each panel is named by its own
              column heading rather than by the phone tab, which is hidden from lg. */}
          {autoAccept === false && (
            <div
              role="tabpanel"
              id="board-panel-incoming"
              aria-labelledby="board-heading-incoming"
              className={activePhase === 'incoming' ? 'flex lg:flex flex-col min-h-0 min-w-0 lg:flex-1' : 'max-lg:hidden lg:flex lg:flex-1 lg:flex-col min-h-0 min-w-0'}
            >
              <BoardColumn
                phase="incoming"
                tone="amber"
                count={incoming.length}
                loading={loading}
                emptyText="Nothing waiting"
              >
                {incoming.map((order) => (
                  <OrderCard
                    key={order.id}
                    order={order}
                    updating={updating === order.id}
                    onReprintKitchen={() => printOrderSlip(order, 'kitchen')}
                    onReprintCustomer={() => printOrderSlip(order, 'customer')}
                    onAccept={() => decideAccept(order.id)}
                    onReject={() => (order.has_voucher ? setRejectOrder(order) : decideReject(order.id))}
                  />
                ))}
              </BoardColumn>
              {actionError && (
                <p role="alert" className="mx-4 mt-3 rounded-lg bg-red-500/15 px-3 py-2 text-xs text-red-300">
                  {actionError}
                </p>
              )}
            </div>
          )}

          {/* Preparing */}
          <div
            role="tabpanel"
            id="board-panel-preparing"
            aria-labelledby="board-heading-preparing"
            className={activePhase === 'preparing' ? 'flex lg:flex flex-col min-h-0 min-w-0 lg:flex-1' : 'max-lg:hidden lg:flex lg:flex-1 lg:flex-col min-h-0 min-w-0'}
          >
            <BoardColumn
              phase="preparing"
              tone="crimson"
              count={preparing.length}
              loading={loading}
              emptyText="No orders preparing"
            >
              {preparing.map((order) => (
                <OrderCard
                  key={order.id}
                  order={order}
                  onAction={() => updateStatus(order.id, 'ready')}
                  actionLabel="Mark Ready"
                  actionStyle="bg-emerald-500 hover:bg-emerald-400 text-white shadow-lg shadow-emerald-900/40"
                  updating={updating === order.id}
                  onReprintKitchen={() => printOrderSlip(order, 'kitchen')}
                  onReprintCustomer={() => printOrderSlip(order, 'customer')}
                />
              ))}
            </BoardColumn>
          </div>

          {/* Ready */}
          <div
            role="tabpanel"
            id="board-panel-ready"
            aria-labelledby="board-heading-ready"
            className={activePhase === 'ready' ? 'flex lg:flex flex-col min-h-0 min-w-0 lg:flex-1' : 'max-lg:hidden lg:flex lg:flex-1 lg:flex-col min-h-0 min-w-0'}
          >
            <BoardColumn
              phase="ready"
              tone="green"
              count={ready.length}
              loading={loading}
              emptyText="No orders ready"
            >
              {ready.map((order) => (
                <OrderCard
                  key={order.id}
                  order={order}
                  onAction={order.order_type === 'pickup'
                    ? () => updateStatus(order.id, 'delivered')
                    : () => openDriverModal(order)
                  }
                  actionLabel={order.order_type === 'pickup' ? '✓ Mark Collected' : 'Dispatch & Print'}
                  actionStyle={order.order_type === 'pickup'
                    ? 'bg-amber-500 hover:bg-amber-400 text-white shadow-lg shadow-amber-900/40'
                    : 'bg-sky-500 hover:bg-sky-400 text-white shadow-lg shadow-sky-900/40'
                  }
                  updating={updating === order.id}
                  onReprintKitchen={() => printOrderSlip(order, 'kitchen')}
                  onReprintCustomer={() => printOrderSlip(order, 'customer')}
                  onSendBackToPrep={() => sendBackToPrep(order.id)}
                />
              ))}
            </BoardColumn>
          </div>

        </div>

      </div>

      {/* Receipts — only visible during print */}
      {printOrder && printMode === 'kitchen' && <KitchenTicket order={printOrder} />}
      {printOrder && printMode === 'customer' && <CustomerReceipt order={printOrder} />}
      {printRefund && <RefundReceiptSlip data={printRefund} print />}

      {rejectOrder && (
        <RejectVoucherModal
          orderRef={rejectOrder.id.slice(-6).toUpperCase()}
          onKeep={() => setRejectOrder(null)}
          onReject={(reinstate) => decideReject(rejectOrder.id, reinstate)}
        />
      )}

      {/* Driver Select Modal */}
      {driverModalOrder && (
        <div className="fixed inset-0 z-[300] flex items-center justify-center bg-black/70 backdrop-blur-sm">
          <div className="bg-[#1a1a1a] border border-white/15 rounded-2xl p-6 w-full max-w-sm shadow-2xl">
            <div className="flex items-center justify-between mb-5">
              <div>
                <p className="font-black text-white text-base">Select Driver</p>
                <p className="text-xs text-white/40 mt-0.5">
                  Order #{driverModalOrder.id.slice(-6).toUpperCase()}
                </p>
              </div>
              <button
                onClick={() => setDriverModalOrder(null)}
                className="p-1.5 rounded-lg text-white/30 hover:text-white hover:bg-white/10 transition-colors"
              >
                ✕
              </button>
            </div>

            {driversLoading ? (
              <div className="flex items-center justify-center py-8">
                <RefreshCw size={20} className="text-white/30 animate-spin" />
              </div>
            ) : availableDrivers.length === 0 ? (
              <div className="text-center py-8">
                <Truck size={32} className="text-white/20 mx-auto mb-2" />
                <p className="text-white/40 text-sm">No active drivers</p>
              </div>
            ) : (
              <div className="space-y-2">
                {availableDrivers.map((driver) => {
                  const load = driver.active_orders ?? 0
                  const loadColor = load === 0 ? 'bg-emerald-500' : load === 1 ? 'bg-amber-500' : 'bg-red-500'
                  const loadLabel = load === 0 ? 'Available' : `${load} active`
                  return (
                    <button
                      key={driver.id}
                      onClick={() => handleDispatch(driver)}
                      className="w-full flex items-center gap-3 p-3 rounded-xl bg-white/5 hover:bg-white/10 border border-transparent hover:border-sky-500/30 transition-all text-left group"
                    >
                      <div className="w-9 h-9 rounded-xl bg-sky-500/20 flex items-center justify-center shrink-0 group-hover:bg-sky-500/30 transition-colors">
                        <Truck size={16} className="text-sky-400" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="font-bold text-white text-sm">{driver.name}</p>
                        {driver.phone && (
                          <p className="text-xs text-white/40">{driver.phone}</p>
                        )}
                      </div>
                      <span className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold text-white ${loadColor}`}>
                        <span className="w-1.5 h-1.5 rounded-full bg-white/60" />
                        {loadLabel}
                      </span>
                    </button>
                  )
                })}
              </div>
            )}

            <button
              onClick={() => setDriverModalOrder(null)}
              className="w-full mt-4 py-2.5 rounded-xl border border-white/10 text-white/40 hover:text-white text-sm font-bold transition-colors"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

    </div>
  )
}
