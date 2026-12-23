'use client'

import { contactValue, useStoreSnapshot } from '@/lib/use-vat-display'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import Link from 'next/link'
import { Clock, RefreshCw } from 'lucide-react'
import { supabase } from '@/lib/supabase-browser'
import type { User } from '@supabase/supabase-js'
import toast from 'react-hot-toast'
import { escapeHtml } from '@/lib/utils/escape-html'
import { formatExtra } from '@/lib/order-modifiers'
import { buildReorderLines, type ReorderMenuRow } from '@/lib/reorder'
import { isLiveStatus } from '@/lib/account/order-progress'
import { partitionOrders } from '@/lib/account/order-partition'
import { PROMO_PREFILL_KEY } from '@/lib/use-cart'
import { AccountHero } from '@/components/account/AccountHero'
import { AccountTabs } from '@/components/account/AccountTabs'
import { ActiveOrderCard } from '@/components/account/ActiveOrderCard'
import { HistoryList } from '@/components/account/HistoryList'
import { OffersList } from '@/components/account/OffersList'
import { RewardsSummary } from '@/components/account/RewardsSummary'
import { ProfileForm } from '@/components/account/ProfileForm'
import { AddressBook, type AccountAddress, type AddressDraft } from '@/components/account/AddressBook'
import { AccountSecurity } from '@/components/account/AccountSecurity'
import { MarketingPreference } from '@/components/account/MarketingPreference'
import { EmptyState, SectionHeading } from '@/components/account/ui'
import { resetRedirectUrl } from '@/lib/auth/password-reset'
import {
  parseTab,
  type Order,
  type OrderItem,
  type Profile,
  type PromoCode,
  type TabId,
  type Wallet,
} from '@/components/account/types'

const ORDER_SELECT = `
  id, status, order_type, delivery_status, total_amount, created_at, accepted_at, rejection_reason,
  customer_name, customer_phone, delivery_address, delivery_postcode, customer_notes,
  promo_code_used, discount_applied, applied_deals,
  order_items(id, menu_item_id, item_name, quantity, unit_price, extras, removals, spicy_level, additions, notes)
`

const ACTIVE_REFRESH_MS = 60_000

function itemModifiers(item: OrderItem): string[] {
  return [
    ...(item.spicy_level ? [`Spicy: ${item.spicy_level}`] : []),
    ...(item.removals ?? []).map((r) => `NO ${r}`),
    ...(item.additions ?? []).map((a) => `+ ${a}`),
    ...(item.extras ?? []).map((e) => `+ ${formatExtra(e)}`),
  ]
}

export default function AccountPage() {
  const router = useRouter()
  const searchParams = useSearchParams()

  const storeAddress = contactValue(useStoreSnapshot()?.store_address)
  const [user, setUser] = useState<User | null>(null)
  const [loading, setLoading] = useState(true)
  const [tab, setTab] = useState<TabId>(() => parseTab(searchParams.get('tab')))

  const [activeOrders, setActiveOrders] = useState<Order[]>([])
  const [activeLoading, setActiveLoading] = useState(false)
  const [activeRefreshedAt, setActiveRefreshedAt] = useState<Date | null>(null)
  const [now, setNow] = useState(() => new Date())

  const [historyOrders, setHistoryOrders] = useState<Order[]>([])
  const [historyLoading, setHistoryLoading] = useState(false)
  const [historyLoaded, setHistoryLoaded] = useState(false)

  const [wallet, setWallet] = useState<Wallet | null>(null)
  const [walletLoading, setWalletLoading] = useState(false)
  const [walletLoaded, setWalletLoaded] = useState(false)

  const [offers, setOffers] = useState<PromoCode[]>([])
  const [offersLoaded, setOffersLoaded] = useState(false)

  const [profile, setProfile] = useState<Profile>({ full_name: null, phone: null, address: null })
  const [profileLoading, setProfileLoading] = useState(false)
  const [profileLoaded, setProfileLoaded] = useState(false)
  const [profileSaving, setProfileSaving] = useState(false)
  const [profileSaved, setProfileSaved] = useState(false)
  const [profileError, setProfileError] = useState<string | null>(null)

  // The address book, loaded with the profile: same screen, same customer.
  const [addresses, setAddresses] = useState<AccountAddress[]>([])
  const [addressesLoading, setAddressesLoading] = useState(true)
  const [addressBusyId, setAddressBusyId] = useState<string | null>(null)
  const [addressError, setAddressError] = useState<string | null>(null)

  const [resetSent, setResetSent] = useState(false)
  const [resetLoading, setResetLoading] = useState(false)
  const [closeLoading, setCloseLoading] = useState(false)
  const [closeError, setCloseError] = useState<string | null>(null)

  const [reorderBusyId, setReorderBusyId] = useState<string | null>(null)

  const menuCache = useRef<ReorderMenuRow[] | null>(null)

  // ── Data ────────────────────────────────────────────────────────────────────

  const fetchActiveOrders = useCallback(async () => {
    setActiveLoading(true)
    // One fetch of the customer's recent orders, then the pure partition decides the two
    // tabs. The old pair of exclusion queries let a declined order into both: a decline is
    // `cancelled` with a null delivery_status, so it matched "not delivered and not failed".
    const { data } = await supabase
      .from('orders')
      .select(ORDER_SELECT)
      .order('created_at', { ascending: false })
      .limit(100)
    const split = partitionOrders((data ?? []) as Order[])
    setActiveOrders(split.active)
    setHistoryOrders(split.history)
    setHistoryLoaded(true)
    setActiveLoading(false)
    setActiveRefreshedAt(new Date())
  }, [])

  const fetchHistory = useCallback(async () => {
    // The same single query fills both tabs, so they can never disagree or double-count.
    setHistoryLoading(true)
    await fetchActiveOrders()
    setHistoryLoading(false)
  }, [fetchActiveOrders])

  const fetchWallet = useCallback(async () => {
    setWalletLoading(true)
    try {
      const res = await fetch('/api/rewards')
      if (res.ok) setWallet((await res.json()) as Wallet)
    } catch {
      // offline: keep whatever is showing
    }
    setWalletLoading(false)
    setWalletLoaded(true)
  }, [])

  // Points the shop has just added or taken show when the customer comes back to the tab.
  useEffect(() => {
    if (!walletLoaded) return
    window.addEventListener('focus', fetchWallet)
    return () => window.removeEventListener('focus', fetchWallet)
  }, [walletLoaded, fetchWallet])

  const fetchOffers = useCallback(async () => {
    try {
      const res = await fetch('/api/promo-codes')
      if (res.ok) setOffers((await res.json()) as PromoCode[])
    } catch {
      setOffers([])
    }
    setOffersLoaded(true)
  }, [])

  const fetchAddresses = useCallback(async () => {
    setAddressesLoading(true)
    try {
      const res = await fetch('/api/account/addresses', { cache: 'no-store' })
      if (!res.ok) { setAddresses([]); return }
      const data = await res.json()
      setAddresses((data.addresses ?? []) as AccountAddress[])
    } catch {
      setAddresses([])
    } finally {
      setAddressesLoading(false)
    }
  }, [])

  const addressRequest = useCallback(async (url: string, init?: RequestInit) => {
    const res = await fetch(url, { ...init, headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) } })
    const body = await res.json().catch(() => ({}))
    if (!res.ok) {
      setAddressError(body.error ?? 'Could not save that address')
      return false
    }
    setAddressError(null)
    await fetchAddresses()
    return true
  }, [fetchAddresses])

  const addAddress = useCallback((draft: AddressDraft) =>
    addressRequest('/api/account/addresses', { method: 'POST', body: JSON.stringify(draft) }), [addressRequest])

  const updateAddress = useCallback((id: string, draft: AddressDraft) =>
    addressRequest(`/api/account/addresses/${id}`, { method: 'PATCH', body: JSON.stringify(draft) }), [addressRequest])

  const setDefaultAddress = useCallback(async (id: string) => {
    setAddressBusyId(id)
    await addressRequest(`/api/account/addresses/${id}`, { method: 'PATCH', body: JSON.stringify({ is_default: true }) })
    setAddressBusyId(null)
  }, [addressRequest])

  const deleteAddress = useCallback(async (id: string) => {
    setAddressBusyId(id)
    await addressRequest(`/api/account/addresses/${id}`, { method: 'DELETE' })
    setAddressBusyId(null)
  }, [addressRequest])

  const fetchProfile = useCallback(async (userId: string) => {
    setProfileLoading(true)
    // Scope to this user: an unfiltered read can return another row.
    const { data } = await supabase
      .from('profiles')
      .select('full_name, phone, address')
      .eq('id', userId)
      .maybeSingle()
    if (data) setProfile(data as Profile)
    setProfileLoading(false)
    setProfileLoaded(true)
  }, [])

  // ── Auth + first paint ──────────────────────────────────────────────────────

  useEffect(() => {
    supabase.auth.getUser().then(({ data: { user: u } }) => {
      if (!u) {
        router.push('/sign-in')
        return
      }
      setUser(u)
      setLoading(false)
      fetchActiveOrders()
      fetchHistory()
      fetchWallet()
      void fetchAddresses()
      // A deep link (?tab=offers|profile) must not open on an empty panel.
      const initialTab = parseTab(searchParams.get('tab'))
      if (initialTab === 'offers') fetchOffers()
      if (initialTab === 'profile') fetchProfile(u.id)
    })
  }, [router, fetchActiveOrders, fetchHistory, fetchWallet, fetchOffers, fetchProfile, fetchAddresses, searchParams])

  // A minute clock keeps the elapsed labels honest without a per-card timer.
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 60_000)
    return () => window.clearInterval(id)
  }, [])

  // Refresh only while the tab is actually being looked at.
  useEffect(() => {
    const id = window.setInterval(() => {
      if (document.visibilityState === 'visible') fetchActiveOrders()
    }, ACTIVE_REFRESH_MS)
    return () => window.clearInterval(id)
  }, [fetchActiveOrders])

  // Lazy-load a tab the first time it is opened. Deliberately not an effect:
  // the fetch belongs to the click that needs it.
  function ensureTabLoaded(next: TabId) {
    if (next === 'offers' && !offersLoaded) fetchOffers()
    if (next === 'profile' && !profileLoaded) fetchProfile(user?.id ?? '')
    if (next === 'rewards') fetchWallet()
  }

  // Newest order that can realistically be rebuilt, for the hero's Order again.
  const lastMenuOrder = useMemo(() => {
    const candidates = [...activeOrders, ...historyOrders]
    if (candidates.length === 0) return null
    return candidates.reduce((a, b) => (new Date(a.created_at) > new Date(b.created_at) ? a : b))
  }, [activeOrders, historyOrders])

  // ── Tab routing ─────────────────────────────────────────────────────────────

  function changeTab(next: TabId) {
    setTab(next)
    ensureTabLoaded(next)
    const url = new URL(window.location.href)
    if (next === 'active') url.searchParams.delete('tab')
    else url.searchParams.set('tab', next)
    window.history.replaceState(null, '', `${url.pathname}${url.search}`)
  }

  // ── Actions ─────────────────────────────────────────────────────────────────

  async function loadMenu(): Promise<ReorderMenuRow[] | null> {
    if (menuCache.current) return menuCache.current
    try {
      const res = await fetch('/api/menu-items')
      if (!res.ok) return null
      menuCache.current = (await res.json()) as ReorderMenuRow[]
      return menuCache.current
    } catch {
      return null
    }
  }

  async function handleReorder(order: Order) {
    setReorderBusyId(order.id)
    const menu = await loadMenu()
    if (!menu) {
      toast.error('Could not load the menu. Please try again.')
      setReorderBusyId(null)
      return
    }

    const { lines, dropped, allUnavailable } = buildReorderLines(order.order_items, menu)
    if (allUnavailable) {
      toast.error('None of these items are available right now.')
      setReorderBusyId(null)
      return
    }
    if (dropped.length > 0) {
      toast(`${dropped.length} item${dropped.length === 1 ? ' is' : 's are'} no longer available and ${dropped.length === 1 ? 'was' : 'were'} left out.`)
    }

    sessionStorage.setItem('pendingCart', JSON.stringify(lines))
    // A reorder is loose items: an earlier basket's deals must not follow it to checkout.
    sessionStorage.removeItem('pendingDeals')
    sessionStorage.removeItem('pendingPins')
    router.push('/checkout')
  }

  function handleUseOffer(code: string) {
    navigator.clipboard.writeText(code).catch(() => {})
    sessionStorage.setItem(PROMO_PREFILL_KEY, code)
    toast.success(`${code} copied. It is ready to apply at checkout.`)
    router.push('/checkout')
  }

  function handlePrintReceipt(order: Order) {
    const win = window.open('', '_blank')
    if (!win) return
    const subtotal = order.order_items.reduce((s, i) => s + i.unit_price * i.quantity, 0)
    const discount = Number(order.discount_applied) || 0
    const dealsSavings = (order.applied_deals ?? []).reduce((s, d) => s + d.savings, 0)
    const delivery = Number(order.total_amount) - subtotal + discount + dealsSavings
    const receiptId = escapeHtml(order.id.slice(-6).toUpperCase())
    const rows = order.order_items
      .map(
        (i) => `
      <tr>
        <td style="padding:6px 0;border-bottom:1px solid #eee">${escapeHtml(String(i.quantity))}× ${escapeHtml(i.item_name)}${itemModifiers(i).length ? ` <small style="color:#888">${escapeHtml(itemModifiers(i).join(', '))}</small>` : ''}</td>
        <td style="padding:6px 0;border-bottom:1px solid #eee;text-align:right">£${(i.unit_price * i.quantity).toFixed(2)}</td>
      </tr>`,
      )
      .join('')
    const dealRows = (order.applied_deals ?? [])
      .map((d) => `<tr><td style="padding:4px 0;color:#16a34a">${escapeHtml(d.name)}</td><td style="text-align:right;color:#16a34a">−£${d.savings.toFixed(2)}</td></tr>`)
      .join('')
    win.document.write(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>Receipt #${receiptId}</title>
      <style>body{font-family:Georgia,serif;max-width:480px;margin:40px auto;color:#1a1a1a;line-height:1.5}
      h1{font-size:22px;margin:0 0 2px}p{margin:2px 0}table{width:100%;border-collapse:collapse;margin:16px 0}
      .total{font-weight:bold;font-size:16px}.mono{font-family:monospace;letter-spacing:1px}
      .footer{margin-top:32px;font-size:11px;color:#999;text-align:center}hr{border:none;border-top:1px solid #ddd;margin:16px 0}
      @media print{.no-print{display:none}}</style></head><body>
      <div class="no-print" style="margin-bottom:20px"><button onclick="window.print()" style="padding:8px 20px;cursor:pointer">Print</button></div>
      <h1>Chicken Time Reigate</h1>
      ${storeAddress ? `<p style="color:#888;font-size:13px">${escapeHtml(storeAddress)}</p>` : ''}
      <hr>
      <p><strong>Receipt</strong></p>
      <p class="mono" style="font-size:13px">#${receiptId}</p>
      <p style="font-size:13px;color:#555">${new Date(order.created_at).toLocaleString('en-GB')}</p>
      ${order.customer_name ? `<p style="font-size:13px">Customer: ${escapeHtml(order.customer_name)}</p>` : ''}
      ${order.delivery_address ? `<p style="font-size:13px">Delivery: ${escapeHtml(order.delivery_address)}</p>` : ''}
      <hr>
      <table><tbody>${rows}</tbody></table>
      <table style="margin-top:0"><tbody>
        <tr><td style="padding:4px 0;color:#555">Subtotal</td><td style="text-align:right">£${subtotal.toFixed(2)}</td></tr>
        ${discount > 0 ? `<tr><td style="padding:4px 0;color:#16a34a">Discount (${escapeHtml(order.promo_code_used)})</td><td style="text-align:right;color:#16a34a">−£${discount.toFixed(2)}</td></tr>` : ''}
        ${dealRows}
        ${delivery > 0 ? `<tr><td style="padding:4px 0;color:#555">Delivery</td><td style="text-align:right">£${delivery.toFixed(2)}</td></tr>` : ''}
        <tr class="total"><td style="padding:8px 0;border-top:2px solid #1a1a1a">Total</td><td style="text-align:right;border-top:2px solid #1a1a1a">£${Number(order.total_amount).toFixed(2)}</td></tr>
      </tbody></table>
      <div class="footer"><p>Thank you for ordering with Chicken Time Reigate!</p><p>newchickentime.com</p></div>
    </body></html>`)
    win.document.close()
  }

  async function handleSaveProfile() {
    setProfileSaving(true)
    setProfileError(null)
    const { error } = await supabase.from('profiles').upsert({ id: user!.id, ...profile })
    if (error) {
      setProfileError(error.message)
    } else {
      setProfileSaved(true)
      setTimeout(() => setProfileSaved(false), 3000)
      toast.success('Details saved.')
    }
    setProfileSaving(false)
  }

  async function handlePasswordReset() {
    if (!user?.email) return
    setResetLoading(true)
    await supabase.auth.resetPasswordForEmail(user.email, { redirectTo: resetRedirectUrl(window.location.origin) })
    setResetSent(true)
    setResetLoading(false)
    toast.success('Reset email sent. Check your inbox.')
  }

  async function handleCloseAccount() {
    setCloseLoading(true)
    setCloseError(null)
    const res = await fetch('/api/account/close', { method: 'POST' })
    if (!res.ok) {
      const body = await res.json().catch(() => ({}))
      setCloseError(body.error ?? 'Failed to close account')
      setCloseLoading(false)
      return
    }
    await supabase.auth.signOut()
    router.push('/')
  }

  async function handleSignOut() {
    await supabase.auth.signOut()
    router.push('/sign-in')
    router.refresh()
  }

  // ── Derived ─────────────────────────────────────────────────────────────────

  const liveCount = useMemo(() => activeOrders.filter(isLiveStatus).length, [activeOrders])

  const orderAgain = useMemo(() => {
    if (!lastMenuOrder) return null
    const usable = lastMenuOrder.order_items.filter((i) => i.menu_item_id).length
    if (usable === 0) return null
    return {
      orderId: lastMenuOrder.id,
      itemCount: lastMenuOrder.order_items.reduce((s, i) => s + i.quantity, 0),
      total: Number(lastMenuOrder.total_amount),
      busy: reorderBusyId === lastMenuOrder.id,
    }
  }, [lastMenuOrder, reorderBusyId])

  const counts: Partial<Record<TabId, number>> = {
    active: activeOrders.length,
    offers: offers.length,
  }

  // ── Render ──────────────────────────────────────────────────────────────────

  if (loading) {
    return (
      <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
        <div className="h-52 animate-pulse rounded-3xl bg-zinc-200 dark:bg-white/[0.06]" />
        <div className="mt-6 grid gap-6 lg:grid-cols-[14rem_minmax(0,1fr)]">
          <div className="hidden h-64 animate-pulse rounded-xl bg-zinc-200 lg:block dark:bg-white/[0.06]" />
          <div className="space-y-3">
            <div className="h-40 animate-pulse rounded-2xl bg-zinc-200 dark:bg-white/[0.06]" />
            <div className="h-40 animate-pulse rounded-2xl bg-zinc-200 dark:bg-white/[0.06]" />
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-[70vh] bg-white text-brand-dark dark:bg-[#0f0d0d] dark:text-white">
      <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-8">
        <AccountHero
          email={user?.email}
          profileName={profile.full_name}
          wallet={wallet}
          walletLoading={walletLoading && !wallet}
          orderAgain={orderAgain}
          onOrderAgain={() => lastMenuOrder && handleReorder(lastMenuOrder)}
          onSignOut={handleSignOut}
        />

        <div className="mt-6 grid gap-6 lg:grid-cols-[14rem_minmax(0,1fr)] lg:gap-8">
          <AccountTabs active={tab} counts={counts} onChange={changeTab} />

          <div className="min-w-0">
            {/* Active */}
            <section
              id="account-panel-active"
              role="tabpanel"
              aria-labelledby="account-tab-active"
              hidden={tab !== 'active'}
            >
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <SectionHeading>
                  Live orders
                  {liveCount > 0 && (
                    <span className="ml-2 rounded-full bg-brand-red/15 px-2 py-0.5 align-middle text-[10px] font-bold tabular-nums text-brand-red dark:text-red-400">
                      {liveCount} live
                    </span>
                  )}
                </SectionHeading>
                <button
                  type="button"
                  onClick={fetchActiveOrders}
                  disabled={activeLoading}
                  className="inline-flex min-h-[32px] items-center gap-1.5 rounded-lg px-2 text-xs text-zinc-500 transition-colors hover:text-brand-dark disabled:opacity-50 dark:text-zinc-400 dark:hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-red"
                >
                  <RefreshCw size={12} className={activeLoading ? 'animate-spin' : ''} aria-hidden="true" />
                  {activeRefreshedAt
                    ? `Updated ${activeRefreshedAt.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`
                    : 'Refresh'}
                </button>
              </div>

              {activeLoading && activeOrders.length === 0 ? (
                <div className="space-y-3">
                  <div className="h-56 animate-pulse rounded-2xl bg-zinc-200 dark:bg-white/[0.06]" />
                </div>
              ) : activeOrders.length === 0 ? (
                <EmptyState
                  icon={<Clock size={20} />}
                  title="No live orders"
                  body="When you place an order it shows here with live progress, so you can track it without leaving your account."
                  action={
                    <Link
                      href="/order"
                      className="inline-flex min-h-[44px] items-center rounded-xl bg-brand-red px-5 text-sm font-semibold text-white transition-colors hover:bg-red-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-red focus-visible:ring-offset-2 dark:focus-visible:ring-offset-[#0f0d0d]"
                    >
                      Browse the menu
                    </Link>
                  }
                />
              ) : (
                <div className="space-y-3">
                  {activeOrders.map((order) => (
                    <ActiveOrderCard
                      key={order.id}
                      order={order}
                      now={now}
                      onReorder={handleReorder}
                      reorderBusy={reorderBusyId === order.id}
                    />
                  ))}
                </div>
              )}
            </section>

            {/* History */}
            <section
              id="account-panel-history"
              role="tabpanel"
              aria-labelledby="account-tab-history"
              hidden={tab !== 'history'}
            >
              <div className="mb-3">
                <SectionHeading>Order history</SectionHeading>
              </div>
              <HistoryList
                orders={historyOrders}
                loading={historyLoading && !historyLoaded}
                onReorder={handleReorder}
                onPrintReceipt={handlePrintReceipt}
                reorderBusyId={reorderBusyId}
              />
            </section>

            {/* Offers */}
            <section
              id="account-panel-offers"
              role="tabpanel"
              aria-labelledby="account-tab-offers"
              hidden={tab !== 'offers'}
            >
              <div className="mb-3">
                <SectionHeading>Your offers</SectionHeading>
              </div>
              <OffersList offers={offers} loaded={offersLoaded} onUse={handleUseOffer} />
            </section>

            {/* Rewards */}
            <section
              id="account-panel-rewards"
              role="tabpanel"
              aria-labelledby="account-tab-rewards"
              hidden={tab !== 'rewards'}
            >
              <div className="mb-3">
                <SectionHeading>Rewards</SectionHeading>
              </div>
              <RewardsSummary wallet={wallet} loading={walletLoading && !wallet} />
            </section>

            {/* Profile */}
            <section
              id="account-panel-profile"
              role="tabpanel"
              aria-labelledby="account-tab-profile"
              hidden={tab !== 'profile'}
            >
              <div className="mb-3">
                <SectionHeading>Your details</SectionHeading>
              </div>
              <ProfileForm
                profile={profile}
                loading={profileLoading && !profileLoaded}
                saving={profileSaving}
                saved={profileSaved}
                error={profileError}
                email={user?.email}
                onChange={setProfile}
                onSave={handleSaveProfile}
              />

              <div className="mt-3">
                <AddressBook
                  addresses={addresses}
                  loading={addressesLoading}
                  busyId={addressBusyId}
                  error={addressError}
                  onAdd={addAddress}
                  onUpdate={updateAddress}
                  onSetDefault={setDefaultAddress}
                  onDelete={deleteAddress}
                />
              </div>
            </section>

            {/* Account */}
            <section
              id="account-panel-account"
              role="tabpanel"
              aria-labelledby="account-tab-account"
              hidden={tab !== 'account'}
            >
              <div className="mb-3">
                <SectionHeading>Account and security</SectionHeading>
              </div>
              {user && <MarketingPreference userId={user.id} />}
              <AccountSecurity
                email={user?.email}
                resetSent={resetSent}
                resetLoading={resetLoading}
                onPasswordReset={handlePasswordReset}
                closeError={closeError}
                closeLoading={closeLoading}
                onCloseAccount={handleCloseAccount}
                onSignOut={handleSignOut}
              />
            </section>
          </div>
        </div>
      </div>
    </div>
  )
}
