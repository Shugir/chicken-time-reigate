'use client'

import { refundBadge } from '@/lib/refunds/refund-math'
import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import {
  TrendingUp, TrendingDown, ShoppingBag, BarChart3, Tag, RefreshCw, Loader2,
  Truck, Radio, CheckCircle2, Clock, ArrowRight, AlertTriangle, UtensilsCrossed,
  Bike, PackageCheck, ChefHat,
} from 'lucide-react'
import AdminSidebar from '@/components/admin/admin-sidebar'
import { usePermissions } from '@/components/admin/permissions-provider'
import { formatDateShort, formatDateHeader, formatTime } from '@/lib/utils/format-date'
import {
  ResponsiveContainer, ComposedChart, Area, Bar,
  XAxis, YAxis, CartesianGrid, Tooltip,
} from 'recharts'

// ─── Types ────────────────────────────────────────────────────────────────────

interface OrderItem { item_name: string | null; quantity: number }
interface RecentOrder {
  id: string
  status: string
  order_type: string
  total_amount: number
  refunded_amount?: number | string | null
  refund_status?: string | null
  created_at: string
  customer_name: string | null
  order_items: OrderItem[]
}
interface Pipeline {
  pending_approval: number; preparing: number; ready: number
  dispatched: number; delivered: number; failed: number
}
interface TopItem { name: string; quantity: number; revenue: number }
interface TrendPoint { date: string; revenue: number; orders: number }

interface DashboardData {
  revenue_today: number
  revenue_yesterday: number
  refunded_today?: number
  refunded_today_earlier?: number
  gross_today?: number
  orders_today: number
  orders_today_confirmed: number
  orders_yesterday: number
  avg_order_value: number
  active_promotions: number
  pipeline: Pipeline
  unassigned_deliveries: number
  failed_refunds: number
  drivers_online: number
  drivers_available: number
  drivers_on_delivery: number
  week_trend: TrendPoint[]
  top_items_today: TopItem[]
  recent_orders: RecentOrder[]
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

const gbp = (n: number) => `£${n.toFixed(2)}`

function shortId(id: string) { return '#' + id.replace(/-/g, '').substring(0, 6).toUpperCase() }

function formatItems(items: OrderItem[]): string {
  if (!items?.length) return '—'
  const names = items.slice(0, 2).map((i) => `${i.quantity}× ${i.item_name ?? '?'}`)
  return names.join(', ') + (items.length > 2 ? ` +${items.length - 2}` : '')
}

function timeAgo(iso: string): string {
  const diff = Math.floor((Date.now() - new Date(iso).getTime()) / 60_000)
  if (diff < 1) return 'Just now'
  if (diff < 60) return `${diff}m ago`
  if (diff < 1440) return `${Math.floor(diff / 60)}h ago`
  return formatDateShort(new Date(iso))
}

function pctChange(current: number, previous: number): number | null {
  if (previous <= 0) return null
  return ((current - previous) / previous) * 100
}

// Abandoned (`pending`) checkouts are filtered out server-side, so they never show here.
const STATUS_STYLES: Record<string, { pill: string; dot: string; label?: string }> = {
  pending_approval: { pill: 'bg-red-500/15 text-red-300', dot: 'bg-red-400', label: 'Awaiting accept' },
  cancelled:  { pill: 'bg-zinc-700/50 text-zinc-400',       dot: 'bg-zinc-500'    },
  returned:   { pill: 'bg-zinc-700/50 text-zinc-400',       dot: 'bg-zinc-500'    },
  preparing:  { pill: 'bg-amber-500/15 text-amber-300',     dot: 'bg-amber-400'   },
  ready:      { pill: 'bg-blue-500/15 text-blue-300',       dot: 'bg-blue-400'    },
  dispatched: { pill: 'bg-violet-500/15 text-violet-300',   dot: 'bg-violet-400'  },
  delivered:  { pill: 'bg-emerald-500/15 text-emerald-300', dot: 'bg-emerald-400' },
  failed:     { pill: 'bg-zinc-700/50 text-zinc-400',       dot: 'bg-zinc-500'    },
}

const CHART = {
  grid: '#27272a', tick: '#71717a', red: '#ef4444', blue: '#3b82f6',
}

// ─── Small building blocks ────────────────────────────────────────────────────

function Delta({ value }: { value: number | null }) {
  if (value == null) return <span className="text-[11px] text-zinc-600">No data yesterday</span>
  const up = value >= 0
  return (
    <span className={`inline-flex items-center gap-0.5 text-[11px] font-semibold ${up ? 'text-emerald-400' : 'text-red-400'}`}>
      {up ? <TrendingUp className="w-3 h-3" /> : <TrendingDown className="w-3 h-3" />}
      {up ? '+' : ''}{value.toFixed(0)}% vs yesterday
    </span>
  )
}

function KpiCard({ label, value, icon: Icon, accent, footer, loading }: {
  label: string
  value: string
  icon: React.ElementType
  accent: 'emerald' | 'blue' | 'amber' | 'violet'
  footer: React.ReactNode
  loading: boolean
}) {
  const tones = {
    emerald: { ring: 'border-emerald-500/20', chip: 'bg-emerald-500/10', icon: 'text-emerald-400' },
    blue:    { ring: 'border-blue-500/20',    chip: 'bg-blue-500/10',    icon: 'text-blue-400'    },
    amber:   { ring: 'border-amber-500/20',   chip: 'bg-amber-500/10',   icon: 'text-amber-400'   },
    violet:  { ring: 'border-violet-500/20',  chip: 'bg-violet-500/10',  icon: 'text-violet-400'  },
  }[accent]

  return (
    <div className={`bg-zinc-900 border ${tones.ring} rounded-2xl p-5 flex flex-col gap-4`}>
      <div className="flex items-center justify-between">
        <span className="text-[13px] font-medium text-zinc-400">{label}</span>
        <div className={`w-9 h-9 rounded-xl ${tones.chip} flex items-center justify-center shrink-0`}>
          <Icon className={`w-[18px] h-[18px] ${tones.icon}`} aria-hidden="true" />
        </div>
      </div>
      {loading ? (
        <div className="h-8 w-24 bg-zinc-800 rounded-lg animate-pulse" />
      ) : (
        <p className="text-[28px] leading-none font-bold text-white tracking-tight tabular-nums">{value}</p>
      )}
      <div className="min-h-[18px]">{footer}</div>
    </div>
  )
}

function Panel({ title, subtitle, action, children, className = '' }: {
  title: string
  subtitle?: string
  action?: React.ReactNode
  children: React.ReactNode
  className?: string
}) {
  return (
    <section className={`bg-zinc-900 border border-zinc-800/70 rounded-2xl overflow-hidden flex flex-col ${className}`}>
      <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-zinc-800/70">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-white">{title}</h2>
          {subtitle && <p className="text-xs text-zinc-500 mt-0.5 truncate">{subtitle}</p>}
        </div>
        {action}
      </div>
      <div className="flex-1 min-w-0">{children}</div>
    </section>
  )
}

// ─── Page ─────────────────────────────────────────────────────────────────────

const POLL_MS = 30_000

export default function DashboardPage() {
  const { can } = usePermissions()
  const [data, setData]             = useState<DashboardData | null>(null)
  const [loading, setLoading]       = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null)

  const fetchData = useCallback(async (silent = false) => {
    if (!silent) setRefreshing(true)
    try {
      const res = await fetch('/api/admin/dashboard', { cache: 'no-store' })
      if (res.ok) {
        setData(await res.json())
        setLastUpdated(new Date())
      }
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }, [])

  useEffect(() => {
    // fetchData only sets state after its fetch resolves, so this subscribes to
    // fresh metrics rather than triggering a synchronous cascade.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void fetchData(true)
    const timer = setInterval(() => void fetchData(true), POLL_MS)
    return () => clearInterval(timer)
  }, [fetchData])

  const revenueDelta = data ? pctChange(data.revenue_today, data.revenue_yesterday) : null
  const ordersDelta  = data ? pctChange(data.orders_today_confirmed, data.orders_yesterday) : null
  const pending      = data?.pipeline.pending_approval ?? 0
  const unassigned   = data?.unassigned_deliveries ?? 0
  const failedRefunds = data?.failed_refunds ?? 0
  const canReceipts  = can('Receipts')
  // Live orders are worked in the admin's own Orders page; the kitchen has its own app.
  const ordersHref   = can('Orders') ? '/admin/orders' : '/admin/dashboard'

  const pipelineTiles = data ? [
    { key: 'pending_approval', label: 'To accept',   count: data.pipeline.pending_approval, tone: 'text-red-400',     dot: 'bg-red-400',     icon: AlertTriangle, href: ordersHref },
    { key: 'preparing',  label: 'Preparing',        count: data.pipeline.preparing,  tone: 'text-amber-400',   dot: 'bg-amber-400',   icon: ChefHat,       href: ordersHref },
    { key: 'ready',      label: 'Ready',            count: data.pipeline.ready,      tone: 'text-blue-400',    dot: 'bg-blue-400',    icon: PackageCheck,  href: ordersHref },
    { key: 'dispatched', label: 'Out for delivery', count: data.pipeline.dispatched, tone: 'text-violet-400', dot: 'bg-violet-400',  icon: Bike,          href: ordersHref },
    { key: 'delivered',  label: 'Completed',        count: data.pipeline.delivered,  tone: 'text-emerald-400', dot: 'bg-emerald-400', icon: CheckCircle2,  href: canReceipts ? '/admin/receipts' : '/admin/dashboard' },
  ] : []

  const topMax = Math.max(1, ...(data?.top_items_today.map((i) => i.quantity) ?? [1]))

  return (
    <div className="min-h-screen bg-zinc-950 text-white flex">
      <AdminSidebar />

      <main className="flex-1 flex flex-col min-w-0 overflow-auto">
        {/* ── Header ── */}
        <header className="flex flex-wrap items-center justify-between gap-3 px-4 sm:px-8 py-4 border-b border-zinc-800/60 bg-zinc-950/85 backdrop-blur-sm sticky top-0 z-10">
          <div>
            <h1 className="text-xl font-bold text-white">Dashboard</h1>
            <p className="text-sm text-zinc-500 mt-0.5">{formatDateHeader(new Date())}</p>
          </div>
          <div className="flex items-center gap-3">
            <span className="hidden sm:flex items-center gap-2 text-[11px] text-zinc-500" aria-live="polite">
              <span className="relative flex w-2 h-2" aria-hidden="true">
                <span className="absolute inline-flex w-full h-full rounded-full bg-emerald-400 opacity-60 animate-ping" />
                <span className="relative inline-flex w-2 h-2 rounded-full bg-emerald-500" />
              </span>
              {lastUpdated ? `Live · updated ${formatTime(lastUpdated)}` : 'Live · updating every 30s'}
            </span>
            <button
              onClick={() => void fetchData(false)}
              disabled={refreshing}
              className="flex items-center gap-2 px-3 py-2 rounded-lg border border-zinc-800 text-sm font-medium text-zinc-400 hover:text-white hover:bg-zinc-800 transition-colors disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-red"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
              Refresh
            </button>
          </div>
        </header>

        <div className="flex-1 min-w-0 px-4 sm:px-8 py-5 space-y-5">

          {/* ── Needs attention ── */}
          {!loading && (pending > 0 || unassigned > 0 || failedRefunds > 0) && (
            <div className="flex flex-col sm:flex-row sm:items-center gap-3 rounded-2xl border border-red-500/25 bg-red-500/[0.07] px-4 py-3.5">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="w-8 h-8 rounded-lg bg-red-500/15 flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-4 h-4 text-red-400" aria-hidden="true" />
                </span>
                <p className="text-sm text-red-100 font-medium">
                  {pending > 0 && <>{pending} order{pending === 1 ? '' : 's'} waiting to be accepted</>}
                  {pending > 0 && unassigned > 0 && <span className="text-red-300/60"> · </span>}
                  {unassigned > 0 && <>{unassigned} deliver{unassigned === 1 ? 'y' : 'ies'} not assigned to a driver</>}
                  {(pending > 0 || unassigned > 0) && failedRefunds > 0 && <span className="text-red-300/60"> · </span>}
                  {failedRefunds > 0 && <>{failedRefunds} {failedRefunds === 1 ? 'refund failed: the customer has' : 'refunds failed: the customers have'} not been repaid</>}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 sm:ml-auto shrink-0">
                {pending > 0 && (
                  <Link
                    href="/kitchen"
                    className="installed:hidden inline-flex items-center gap-1.5 rounded-lg bg-brand-red px-3 py-1.5 text-xs font-semibold text-white hover:opacity-90 transition-opacity focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
                  >
                    Open Kitchen <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </Link>
                )}
                {unassigned > 0 && (
                  <Link
                    href="/admin/dispatch"
                    className="installed:hidden inline-flex items-center gap-1.5 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-1.5 text-xs font-semibold text-red-200 hover:bg-red-500/20 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-400"
                  >
                    Assign drivers <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </Link>
                )}
                {failedRefunds > 0 && (
                  <Link
                    href="/admin/refunds?view=failed"
                    className="inline-flex items-center gap-1.5 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-1.5 text-xs font-semibold text-red-200 hover:bg-red-500/20 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-400"
                  >
                    Review refunds <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </Link>
                )}
              </div>
            </div>
          )}

          {/* ── KPIs ── */}
          <div className="grid grid-cols-2 xl:grid-cols-4 gap-4">
            <KpiCard
              label={data?.refunded_today ? `Net sales today (inc. VAT, −${gbp(data.refunded_today)} refunds)` : 'Net sales today (inc. VAT)'}
              value={data ? gbp(data.revenue_today) : '—'}
              icon={TrendingUp}
              accent="emerald"
              loading={loading}
              footer={loading ? <span className="text-[11px] text-zinc-600">—</span> : (
                <span className="flex flex-col gap-1">
                  <Delta value={revenueDelta} />
                  {!!data?.refunded_today_earlier && (
                    <span className="text-[11px] text-zinc-400 tabular-nums">Includes {gbp(data.refunded_today_earlier)} refunded today for orders from earlier dates</span>
                  )}
                </span>
              )}
            />
            <KpiCard
              label="Orders today"
              value={data ? String(data.orders_today) : '—'}
              icon={ShoppingBag}
              accent="blue"
              loading={loading}
              footer={
                data
                  ? <span className="text-[11px] text-zinc-500">{data.orders_today_confirmed} confirmed · <Delta value={ordersDelta} /></span>
                  : <span className="text-[11px] text-zinc-600">—</span>
              }
            />
            <KpiCard
              label="Avg order value"
              value={data ? gbp(data.avg_order_value) : '—'}
              icon={BarChart3}
              accent="amber"
              loading={loading}
              footer={<span className="text-[11px] text-zinc-500">Across confirmed orders</span>}
            />
            <KpiCard
              label="Active promotions"
              value={data ? String(data.active_promotions) : '—'}
              icon={Tag}
              accent="violet"
              loading={loading}
              footer={<span className="text-[11px] text-zinc-500">{data ? `${data.drivers_online} drivers on shift` : '—'}</span>}
            />
          </div>

          {/* ── Live pipeline ── */}
          <Panel
            title="Order pipeline"
            subtitle="Today, live"
            action={
              <Link href="/admin/dispatch" className="installed:hidden inline-flex items-center gap-1 text-xs font-medium text-zinc-500 hover:text-white transition-colors">
                Dispatch <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </Link>
            }
          >
            <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-5 divide-zinc-800/60 sm:divide-x">
              {loading
                ? Array.from({ length: 5 }).map((_, i) => (
                    <div key={i} className="px-5 py-4">
                      <div className="h-7 w-10 bg-zinc-800 rounded animate-pulse mb-2" />
                      <div className="h-3 w-20 bg-zinc-800 rounded animate-pulse" />
                    </div>
                  ))
                : pipelineTiles.map((t) => {
                    const Icon = t.icon
                    return (
                      <Link
                        key={t.key}
                        href={t.href}
                        className="group px-4 py-4 flex items-center gap-3 hover:bg-zinc-800/30 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-red"
                      >
                        <span className="w-8 h-8 rounded-lg bg-zinc-800/70 flex items-center justify-center shrink-0">
                          <Icon className={`w-4 h-4 ${t.tone}`} aria-hidden="true" />
                        </span>
                        <span className="min-w-0">
                          <span className="block text-2xl font-bold text-white tabular-nums leading-none">{t.count}</span>
                          <span className="flex items-center gap-1.5 mt-1.5">
                            <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${t.dot}`} aria-hidden="true" />
                            <span className="text-xs text-zinc-500 group-hover:text-zinc-300 transition-colors truncate">{t.label}</span>
                          </span>
                        </span>
                      </Link>
                    )
                  })}
            </div>
          </Panel>

          {/* ── Trend + fleet ── */}
          <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">
            <Panel
              title="Revenue · last 7 days"
              subtitle="Confirmed orders per day"
              className="xl:col-span-2"
              action={
                <span className="flex items-center gap-4 text-[11px] text-zinc-500">
                  <span className="flex items-center gap-1.5"><span className="w-3 h-0.5 rounded bg-red-500" aria-hidden="true" />Revenue</span>
                  <span className="flex items-center gap-1.5"><span className="w-3 h-2.5 rounded bg-blue-500/50" aria-hidden="true" />Orders</span>
                </span>
              }
            >
              <div className="px-3 pt-4 pb-2">
                {loading ? (
                  <div className="h-56 flex items-center justify-center"><Loader2 className="w-6 h-6 text-zinc-700 animate-spin" /></div>
                ) : data?.week_trend.length ? (
                  <ResponsiveContainer width="100%" height={224}>
                    <ComposedChart data={data.week_trend} margin={{ top: 4, right: 4, left: -12, bottom: 0 }}>
                      <defs>
                        <linearGradient id="dashRevGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor={CHART.red} stopOpacity={0.28} />
                          <stop offset="95%" stopColor={CHART.red} stopOpacity={0} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid stroke={CHART.grid} strokeDasharray="4 4" vertical={false} />
                      <XAxis
                        dataKey="date"
                        tickFormatter={(v: string) => formatDateShort(v)}
                        tick={{ fill: CHART.tick, fontSize: 10 }}
                        axisLine={{ stroke: CHART.grid }}
                        tickLine={false}
                      />
                      <YAxis
                        yAxisId="rev"
                        tickFormatter={(v: number) => `£${v}`}
                        tick={{ fill: CHART.tick, fontSize: 10 }}
                        axisLine={false}
                        tickLine={false}
                        width={54}
                      />
                      <YAxis
                        yAxisId="ord"
                        orientation="right"
                        allowDecimals={false}
                        tick={{ fill: CHART.tick, fontSize: 10 }}
                        axisLine={false}
                        tickLine={false}
                        width={26}
                      />
                      <Tooltip
                        cursor={{ fill: 'rgba(255,255,255,0.03)' }}
                        content={({ active, payload, label }) => {
                          if (!active || !payload?.length) return null
                          const point = payload[0].payload as TrendPoint
                          return (
                            <div className="bg-zinc-900 border border-zinc-700 rounded-xl px-3.5 py-2.5 shadow-xl text-xs">
                              <p className="text-zinc-400 mb-1.5 font-medium">{formatDateShort(String(label))}</p>
                              <p className="text-white font-semibold tabular-nums">{gbp(point.revenue)} revenue</p>
                              <p className="text-zinc-400 mt-0.5">{point.orders} order{point.orders === 1 ? '' : 's'}</p>
                            </div>
                          )
                        }}
                      />
                      <Area
                        yAxisId="rev"
                        type="monotone"
                        dataKey="revenue"
                        stroke={CHART.red}
                        strokeWidth={2}
                        fill="url(#dashRevGrad)"
                        dot={false}
                        activeDot={{ r: 4, fill: CHART.red }}
                        isAnimationActive={false}
                      />
                      <Bar
                        yAxisId="ord"
                        dataKey="orders"
                        fill={CHART.blue}
                        opacity={0.35}
                        radius={[3, 3, 0, 0]}
                        maxBarSize={18}
                        isAnimationActive={false}
                      />
                    </ComposedChart>
                  </ResponsiveContainer>
                ) : (
                  <div className="h-56 flex items-center justify-center text-sm text-zinc-600">No data yet</div>
                )}
              </div>
            </Panel>

            <Panel title="Fleet" subtitle="Drivers on shift right now">
              {loading ? (
                <div className="h-56 flex items-center justify-center"><Loader2 className="w-6 h-6 text-zinc-700 animate-spin" /></div>
              ) : (
                <div className="p-5 space-y-4">
                  <div className="flex items-end justify-between">
                    <div>
                      <p className="text-3xl font-bold text-white tabular-nums leading-none">{data?.drivers_online ?? 0}</p>
                      <p className="text-xs text-zinc-500 mt-1.5">on shift</p>
                    </div>
                    <div className="w-10 h-10 rounded-xl bg-amber-500/10 flex items-center justify-center">
                      <Truck className="w-5 h-5 text-amber-400" aria-hidden="true" />
                    </div>
                  </div>

                  <div className="space-y-2">
                    <div className="flex items-center justify-between rounded-xl bg-zinc-800/40 px-3 py-2.5">
                      <span className="flex items-center gap-2 text-xs text-zinc-400">
                        <span className="w-2 h-2 rounded-full bg-emerald-400" aria-hidden="true" />Available
                      </span>
                      <span className="text-sm font-semibold text-white tabular-nums">{data?.drivers_available ?? 0}</span>
                    </div>
                    <div className="flex items-center justify-between rounded-xl bg-zinc-800/40 px-3 py-2.5">
                      <span className="flex items-center gap-2 text-xs text-zinc-400">
                        <span className="w-2 h-2 rounded-full bg-violet-400" aria-hidden="true" />On delivery
                      </span>
                      <span className="text-sm font-semibold text-white tabular-nums">{data?.drivers_on_delivery ?? 0}</span>
                    </div>
                    {unassigned > 0 && (
                      <div className="flex items-center justify-between rounded-xl bg-amber-500/10 border border-amber-500/20 px-3 py-2.5">
                        <span className="text-xs text-amber-300">Unassigned deliveries</span>
                        <span className="text-sm font-semibold text-amber-300 tabular-nums">{unassigned}</span>
                      </div>
                    )}
                  </div>

                  <Link
                    href="/admin/dispatch"
                    className="installed:hidden flex items-center justify-center gap-1.5 w-full rounded-xl border border-zinc-800 px-3 py-2.5 text-xs font-semibold text-zinc-300 hover:bg-zinc-800 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-red"
                  >
                    <Radio className="w-3.5 h-3.5" aria-hidden="true" /> Open Live Dispatch
                  </Link>
                </div>
              )}
            </Panel>
          </div>

          {/* ── Recent orders + top sellers ── */}
          <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">
            <Panel
              title="Recent orders"
              subtitle="Newest first"
              className="xl:col-span-2"
              action={
                canReceipts ? (
                  <Link href="/admin/receipts" className="inline-flex items-center gap-1 text-xs font-medium text-zinc-500 hover:text-white transition-colors">
                    All receipts <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </Link>
                ) : undefined
              }
            >
              {loading ? (
                <div className="flex items-center justify-center h-56"><Loader2 className="w-7 h-7 text-zinc-700 animate-spin" /></div>
              ) : !data?.recent_orders.length ? (
                <div className="flex flex-col items-center justify-center h-56 text-center px-6">
                  <ShoppingBag className="w-10 h-10 text-zinc-800 mb-3" aria-hidden="true" />
                  <p className="text-zinc-400 text-sm font-medium">No orders yet</p>
                  <p className="text-zinc-600 text-xs mt-1">Orders will appear here as customers buy</p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-zinc-800/60 text-[11px] uppercase tracking-wide text-zinc-600">
                        <th scope="col" className="px-4 py-2.5 text-left font-semibold">Order</th>
                        <th scope="col" className="px-3 py-2.5 text-left font-semibold">Customer</th>
                        <th scope="col" className="px-3 py-2.5 text-left font-semibold hidden 2xl:table-cell">Items</th>
                        <th scope="col" className="px-3 py-2.5 text-left font-semibold">Type</th>
                        <th scope="col" className="px-3 py-2.5 text-left font-semibold">Status</th>
                        <th scope="col" className="px-3 py-2.5 text-right font-semibold">Total</th>
                        <th scope="col" className="px-4 py-2.5 text-right font-semibold">Time</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-800/40">
                      {data.recent_orders.map((order) => {
                        const s = STATUS_STYLES[order.status] ?? STATUS_STYLES.failed
                        const href = canReceipts ? `/admin/receipts?q=${order.id}` : undefined
                        return (
                          <tr key={order.id} className="hover:bg-zinc-800/20 transition-colors group">
                            <td className="px-4 py-3 whitespace-nowrap">
                              {href ? (
                                <Link href={href} className="font-mono text-xs font-semibold text-zinc-300 group-hover:text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-red rounded">
                                  {shortId(order.id)}
                                </Link>
                              ) : (
                                <span className="font-mono text-xs font-semibold text-zinc-300">{shortId(order.id)}</span>
                              )}
                            </td>
                            <td className="px-3 py-3 max-w-[140px]">
                              <span className="block truncate text-xs text-zinc-300">{order.customer_name || '—'}</span>
                            </td>
                            <td className="px-3 py-3 hidden 2xl:table-cell max-w-[220px]">
                              <span className="block truncate text-xs text-zinc-500">{formatItems(order.order_items)}</span>
                            </td>
                            <td className="px-3 py-3 whitespace-nowrap">
                              {order.order_type === 'pickup' ? (
                                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] font-semibold text-emerald-300">
                                  <ShoppingBag className="w-3 h-3" aria-hidden="true" /> Collection
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 rounded-full bg-blue-500/15 px-2 py-0.5 text-[11px] font-semibold text-blue-300">
                                  <Truck className="w-3 h-3" aria-hidden="true" /> Delivery
                                </span>
                              )}
                            </td>
                            <td className="px-3 py-3 whitespace-nowrap">
                              <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold capitalize ${s.pill}`}>
                                <span className={`w-1.5 h-1.5 rounded-full ${s.dot}`} aria-hidden="true" />
                                {s.label ?? order.status.replace(/_/g, ' ')}
                              </span>
                            </td>
                            <td className="px-3 py-3 text-right whitespace-nowrap">
                              <span className="text-sm font-semibold text-white tabular-nums">{gbp(Number(order.total_amount))}</span>
                              {refundBadge(order) && (
                                <span className={`block text-[11px] font-semibold tabular-nums ${order.refund_status === 'full' ? 'text-red-400' : 'text-amber-300'}`}>{refundBadge(order)}</span>
                              )}
                            </td>
                            <td className="px-4 py-3 text-right whitespace-nowrap">
                              <span className="inline-flex items-center gap-1 text-[11px] text-zinc-500">
                                <Clock className="w-3 h-3" aria-hidden="true" />{timeAgo(order.created_at)}
                              </span>
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </Panel>

            <Panel title="Top sellers today" subtitle="By units sold">
              {loading ? (
                <div className="h-56 flex items-center justify-center"><Loader2 className="w-6 h-6 text-zinc-700 animate-spin" /></div>
              ) : !data?.top_items_today.length ? (
                <div className="flex flex-col items-center justify-center h-56 text-center px-6">
                  <UtensilsCrossed className="w-9 h-9 text-zinc-800 mb-3" aria-hidden="true" />
                  <p className="text-zinc-400 text-sm font-medium">Nothing sold yet today</p>
                  <p className="text-zinc-600 text-xs mt-1">Sales will rank here as orders come in</p>
                </div>
              ) : (
                <ol className="p-5 space-y-3.5">
                  {data.top_items_today.map((item, i) => (
                    <li key={item.name}>
                      <div className="flex items-baseline justify-between gap-3 mb-1.5">
                        <span className="flex items-baseline gap-2 min-w-0">
                          <span className={`text-[11px] font-bold tabular-nums ${i === 0 ? 'text-red-400' : 'text-zinc-600'}`}>{i + 1}</span>
                          <span className="text-xs font-medium text-zinc-200 truncate">{item.name}</span>
                        </span>
                        <span className="shrink-0 text-xs text-zinc-400 tabular-nums">
                          {item.quantity} <span className="text-zinc-600">·</span> {gbp(item.revenue)}
                        </span>
                      </div>
                      <div className="h-1.5 rounded-full bg-zinc-800 overflow-hidden">
                        <div
                          className={`h-full rounded-full ${i === 0 ? 'bg-red-500' : 'bg-zinc-600'}`}
                          style={{ width: `${Math.round((item.quantity / topMax) * 100)}%` }}
                        />
                      </div>
                    </li>
                  ))}
                </ol>
              )}
            </Panel>
          </div>
        </div>
      </main>
    </div>
  )
}
