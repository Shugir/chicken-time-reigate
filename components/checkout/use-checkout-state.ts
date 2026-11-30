'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from '@/lib/supabase-browser'
import toast from 'react-hot-toast'
import { generateScheduleSlots, type ScheduleSlot } from '@/lib/utils/schedule-utils'
import { getUKNow, type BusinessHours } from '@/lib/store-status'
import { isRewardRejection, rewardDiscountAmount, type CheckoutReward } from '@/lib/reward-checkout'
import { PROMO_PREFILL_KEY } from '@/lib/use-cart'
import { buildSummary } from '@/lib/checkout/summary'
import { checkoutTotal } from '@/components/checkout/checkout-total'
import type { PendingDeal } from '@/components/Cart/checkout-payload'
import type { MenuItem } from '@/lib/menu-items'
import type { SelectedExtra } from '@/lib/order-modifiers'

export interface CartItem {
  menu_item_id: string
  name: string
  price: number
  quantity: number
  totalPrice: number
  spicy_level?: string
  extras: SelectedExtra[]
  removals: string[]
  additions?: string[]
  notes?: string
}

export interface DeliveryZone {
  id: string
  postcode_prefix: string
  delivery_fee: number
  min_order_amount: number
  free_delivery_threshold: number | null
  is_active: boolean
}

export interface AppliedPromo {
  code: string
  discount_type: 'flat' | 'percentage'
  discount_value: number
  discount_amount: number
}

export interface DealsQuote {
  applied: { deal_id: string; name: string; savings: number }[]
  totalDiscount: number
  /** The menu rows behind those totals, so the saving can be reached without a second call. */
  menu?: MenuItem[]
}

/** What the page hands to /api/checkout. Unchanged from the pre-redesign build. */
export interface CheckoutSubmission {
  items: CartItem[]
  /** Additive, display-only: the cart's deal lines, so the order can print its saving. */
  deals?: { deal_id: string; name: string; price: number; qty: number }[]
  delivery_fee: number
  postcode: string | undefined
  promo_code: string | null
  auto_promo_code: string | null
  reward_promotion_id: string | null
  customer_name: string
  customer_phone: string
  customer_email: string | null
  delivery_address: string | null
  delivery_postcode: string | null
  customer_notes: string | null
  order_type: 'delivery' | 'pickup'
  scheduled_for: string | null
}

const UK_PHONE_RE = /^(\+44|0044|0)(7\d{9}|[1-9]\d{8,9})$/

export function isValidUKPhone(val: string): boolean {
  return UK_PHONE_RE.test(val.replace(/[\s\-().]/g, ''))
}

export function useCheckoutState() {
  // Cart, read once after mount. sessionStorage is invisible to the server, so
  // this cannot be initial state without breaking hydration.
  const [cartItems, setCartItems] = useState<CartItem[]>([])
  const [deals, setDeals] = useState<PendingDeal[]>([])
  const [hydrated, setHydrated] = useState(false)

  const [postcode, setPostcode] = useState('')
  const [zone, setZone] = useState<DeliveryZone | null>(null)
  const [zoneError, setZoneError] = useState<string | null>(null)
  const [zoneLoading, setZoneLoading] = useState(false)
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState<string | null>(null)

  const [promoCode, setPromoCode] = useState('')
  const [promoApplied, setPromoApplied] = useState<AppliedPromo | null>(null)
  const [promoError, setPromoError] = useState<string | null>(null)
  const [promoLoading, setPromoLoading] = useState(false)
  const [autoPromo, setAutoPromo] = useState<{
    code: string | null
    discount_type: string
    discount_value: number
    discount_amount: number
  } | null>(null)
  const [dealsQuote, setDealsQuote] = useState<DealsQuote>({ applied: [], totalDiscount: 0 })
  const [selectedReward, setSelectedReward] = useState<CheckoutReward | null>(null)

  const [customerName, setCustomerName] = useState('')
  const [customerEmail, setCustomerEmail] = useState('')
  const [customerPhone, setCustomerPhone] = useState('')
  const [phoneError, setPhoneError] = useState<string | null>(null)
  const [addressLine1, setAddressLine1] = useState('')
  const [addressLine1Error, setAddressLine1Error] = useState<string | null>(null)
  const [city, setCity] = useState('')
  const [county, setCounty] = useState('')
  const [customerNotes, setCustomerNotes] = useState('')
  const [addressLookupLoading, setAddressLookupLoading] = useState(false)
  const [addressAutoFilled, setAddressAutoFilled] = useState(false)
  const [confirmDetails, setConfirmDetails] = useState(false)
  const [confirmDetailsError, setConfirmDetailsError] = useState(false)
  const [fulfillmentMode, setFulfillmentMode] = useState<'delivery' | 'pickup'>('delivery')
  const [scheduleMode, setScheduleMode] = useState<'asap' | 'scheduled'>('asap')
  const [scheduledFor, setScheduledFor] = useState('')
  const [businessHours, setBusinessHours] = useState<BusinessHours | null>(null)
  const [storeClosedBanner, setStoreClosedBanner] = useState<string | null>(null)

  // ── Initial load: one pass, all in a promise callback ───────────────────────
  // The cart lives in sessionStorage, which the server render cannot see, so it
  // has to arrive after mount: initial state would mismatch hydration. This is
  // the one place the set-state-in-effect exception applies (lib/use-cart.ts
  // does the same for the drawer's cart).
  useEffect(() => {
    let cancelled = false

    try {
      const raw = sessionStorage.getItem('pendingCart')
      const rawDeals = sessionStorage.getItem('pendingDeals')
      const prefill = sessionStorage.getItem(PROMO_PREFILL_KEY)
      const mode = sessionStorage.getItem('fulfillment_mode')
      if (!cancelled) {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- see note above
        if (raw) setCartItems(JSON.parse(raw) as CartItem[])
        if (rawDeals) setDeals(JSON.parse(rawDeals) as PendingDeal[])
        if (prefill) setPromoCode(prefill.trim().toUpperCase())
        if (mode === 'pickup') setFulfillmentMode('pickup')
      }
    } catch {
      // corrupt or blocked storage: start with an empty cart
    }
    // A handed-over voucher is used once and then dropped.
    try {
      sessionStorage.removeItem(PROMO_PREFILL_KEY)
    } catch {
      // blocked storage: nothing to clear
    }

    if (!cancelled) setHydrated(true)

    supabase.auth.getSession().then(({ data: { session } }) => {
      if (!session || cancelled) return
      supabase
        .from('profiles')
        .select('full_name, phone, address')
        .eq('id', session.user.id)
        .maybeSingle()
        .then(({ data }) => {
          if (cancelled || !data) return
          setCustomerName((prev) => prev || data.full_name || '')
          setCustomerPhone((prev) => prev || data.phone || '')
          setAddressLine1((prev) => prev || data.address || '')
        })
      setCustomerEmail((prev) => prev || session.user.email || '')
    })

    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    fetch('/api/store-settings')
      .then((r) => r.json())
      .then((d) => {
        if (d.business_hours) setBusinessHours(d.business_hours as BusinessHours)
        if (!d.isCurrentlyOpen) {
          const msg = d.closedReason || 'Store is currently closed'
          setStoreClosedBanner(d.closedUntil ? `${msg}. ${d.closedUntil}.` : msg)
        } else {
          setStoreClosedBanner(null)
        }
      })
      .catch(() => {})
  }, [])

  // ── Derived money ───────────────────────────────────────────────────────────
  const isPickup = fulfillmentMode === 'pickup'

  // What the customer is charged: priced from the rows /api/checkout receives.
  const subtotal = cartItems.reduce((s, i) => s + i.totalPrice, 0)

  // What the customer is shown: deal cards plus merged rows.
  const summary = useMemo(() => buildSummary(cartItems, deals), [cartItems, deals])

  // Deals are priced by the server against the deal boxes the cart named, and the
  // displayed subtotal is already net of that discount. The saving is therefore a note,
  // shown exactly as the server computed it — the same figure the drawer shows, and the
  // one the order is actually charged against.
  const dealsDiscount = Math.min(dealsQuote.totalDiscount, summary.rowsSubtotal)
  const displayedDealSaving = dealsDiscount

  const dealsBlocked = dealsQuote.totalDiscount > 0
  const activeReward = dealsBlocked ? null : selectedReward
  const rewardDiscount = rewardDiscountAmount(activeReward, summary.displaySubtotal)
  const baseDeliveryFee = zone ? Number(zone.delivery_fee) : 0
  const freeDeliveryApplied = !isPickup && (
    activeReward?.discount_type === 'free_delivery' || !!(
      zone?.free_delivery_threshold &&
      Number(zone.free_delivery_threshold) > 0 &&
      subtotal >= Number(zone.free_delivery_threshold)
    )
  )
  const deliveryFee = isPickup ? 0 : (freeDeliveryApplied ? 0 : baseDeliveryFee)
  const autoDiscount = autoPromo ? autoPromo.discount_amount : 0
  const promoDiscount = promoApplied ? promoApplied.discount_amount : 0

  const total = checkoutTotal({
    displaySubtotal: summary.displaySubtotal,
    dealsSaving: dealsDiscount,
    promoDiscount,
    autoDiscount,
    rewardDiscount,
    deliveryFee,
  })

  // ── Voucher / flash deal / deals quote ──────────────────────────────────────
  useEffect(() => {
    if (subtotal <= 0) return
    fetch('/api/auto-apply')
      .then((r) => r.json())
      .then((data) => {
        if (!data.promo) return
        const p = data.promo
        const discount_amount = p.discount_type === 'percentage'
          ? Math.round(subtotal * (p.discount_value / 100) * 100) / 100
          : Math.min(p.discount_value, subtotal)
        if (subtotal >= (p.min_order_amount ?? 0)) setAutoPromo({ ...p, discount_amount })
      })
      .catch(() => {})
  }, [subtotal])

  useEffect(() => {
    if (cartItems.length === 0) return
    let pins: { item_ids: string[]; price: number }[] = []
    try {
      pins = JSON.parse(sessionStorage.getItem('pendingPins') ?? '[]')
    } catch {
      // A cart handed over without pins is priced the old way by the server.
    }
    fetch('/api/deals/quote', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      // The pins are what make this quote match the drawer: the same boxes, at the same
      // prices. Without them the server re-matches the flat units and can find extra deals.
      body: JSON.stringify({
        items: cartItems.map((i) => ({ menu_item_id: i.menu_item_id, quantity: i.quantity })),
        pins,
      }),
    })
      .then((r) => r.json())
      .then((data) => setDealsQuote(data as DealsQuote))
      .catch(() => {})
  }, [cartItems])

  // ── Schedule slots ──────────────────────────────────────────────────────────
  // Derived from the store hours, so a memo rather than an effect: the only
  // state is the chosen time, which the mode handler seeds and the select edits.
  const scheduleSlots = useMemo<ScheduleSlot[]>(() => {
    if (scheduleMode !== 'scheduled' || !businessHours) return []
    const { weekday: todayKey } = getUKNow()
    const todayHours = businessHours[todayKey]
    if (todayHours && !todayHours.enabled) return []
    return generateScheduleSlots(
      new Date(),
      todayHours?.open ?? '11:00',
      todayHours?.close ?? '22:00',
    )
  }, [scheduleMode, businessHours])

  // ── Actions ─────────────────────────────────────────────────────────────────

  const validatePostcode = useCallback((pc: string) => {
    if (!pc) { setZone(null); setZoneError(null); return }
    setZoneLoading(true)
    fetch(`/api/delivery-zones?postcode=${encodeURIComponent(pc)}`)
      .then((r) => r.json())
      .then((data) => {
        if (data.zone) { setZone(data.zone as DeliveryZone); setZoneError(null) }
        else { setZone(null); setZoneError(data.error ?? 'Sorry, we do not deliver to that postcode.') }
      })
      .catch(() => { setZone(null); setZoneError('Could not check that postcode. Please try again.') })
      .finally(() => setZoneLoading(false))
  }, [])

  function handlePostcodeChange(value: string) {
    setPostcode(value)
    if (debounceRef.current) clearTimeout(debounceRef.current)
    debounceRef.current = setTimeout(() => {
      validatePostcode(value.trim().replace(/\s/g, '').toUpperCase())
    }, 500)
  }

  // One direction only: a reward wins and clears the code, because the API
  // refuses an order carrying both.
  /** Seeds the first available time; the memo cannot write state itself. */
  function defaultSlotForScheduled(): string {
    if (!businessHours) return ''
    const { weekday: todayKey } = getUKNow()
    const todayHours = businessHours[todayKey]
    if (todayHours && !todayHours.enabled) return ''
    const slots = generateScheduleSlots(new Date(), todayHours?.open ?? '11:00', todayHours?.close ?? '22:00')
    return slots[0]?.value ?? ''
  }

  function handleScheduleModeChange(mode: 'asap' | 'scheduled') {
    setScheduleMode(mode)
    setScheduledFor(mode === 'scheduled' ? defaultSlotForScheduled() : '')
  }

  function handleSelectReward(reward: CheckoutReward | null) {
    setSelectedReward(reward)
    if (reward) {
      setPromoCode('')
      setPromoApplied(null)
      setPromoError(null)
    }
  }

  async function handleFindAddress() {
    const pc = postcode.trim().replace(/\s/g, '').toUpperCase()
    if (!pc) { toast.error('Enter a postcode first'); return }
    setAddressLookupLoading(true)
    setAddressAutoFilled(false)
    try {
      const res = await fetch(`https://api.postcodes.io/postcodes/${encodeURIComponent(pc)}`)
      const data = await res.json()
      if (data.status !== 200) { toast.error('Invalid postcode — please check and try again'); return }
      const r = data.result
      const town = r.parish || r.admin_ward || r.admin_district || ''
      setCity(town)
      setCounty(r.admin_county || '')
      setAddressAutoFilled(true)
      validatePostcode(pc)
    } catch {
      toast.error('Could not look up postcode — please try again')
    } finally {
      setAddressLookupLoading(false)
    }
  }

  async function handleApplyPromo() {
    const code = promoCode.trim().toUpperCase()
    if (!code) return
    setPromoLoading(true)
    setPromoError(null)
    setPromoApplied(null)
    try {
      const res = await fetch(`/api/promotions?code=${encodeURIComponent(code)}&subtotal=${summary.displaySubtotal.toFixed(2)}`)
      const data = await res.json()
      if (!res.ok) throw new Error(data.error ?? 'Invalid promo code')
      setPromoApplied(data as AppliedPromo)
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Error applying promo code'
      setPromoError(msg)
      toast.error(msg)
    } finally {
      setPromoLoading(false)
    }
  }

  /** Validates, builds the unchanged payload, and hands it to the caller to POST. */
  function buildSubmission(): CheckoutSubmission | null {
    if (storeClosedBanner) { setSubmitError('Store is currently closed — orders are not being accepted'); return null }
    if ((!isPickup && !zone) || cartItems.length === 0) {
      setSubmitError(isPickup ? 'Your cart is empty' : 'Enter a postcode we deliver to')
      return null
    }
    if (!customerName.trim())              { setSubmitError('Please enter your full name'); return null }
    if (!customerPhone.trim())             { setSubmitError('Please enter your phone number'); return null }
    if (!isValidUKPhone(customerPhone))    { setSubmitError('Please enter a valid UK phone number'); return null }
    if (!isPickup && !addressLine1.trim()) { setSubmitError('Please enter your delivery address'); return null }
    if (scheduleMode === 'scheduled' && !scheduledFor) {
      setSubmitError('Please select a time for your scheduled order')
      return null
    }
    if (!confirmDetails) {
      setConfirmDetailsError(true)
      setSubmitError('Please confirm your details before placing your order')
      return null
    }

    const fullAddress = isPickup
      ? null
      : [addressLine1, city, county, postcode.trim().toUpperCase()].filter(Boolean).join(', ')

    return {
      items: cartItems,
      // Display-only companion (additive): names and the per-box price of each deal, so the
      // stored order can print its own saving. /api/checkout still prices every row.
      deals: deals.map((d) => ({ deal_id: d.deal_id, name: d.name, price: d.price, qty: d.qty })),
      delivery_fee: deliveryFee,
      postcode: isPickup ? undefined : postcode.trim().toUpperCase(),
      promo_code: promoApplied?.code ?? null,
      auto_promo_code: autoPromo?.code ?? null,
      reward_promotion_id: activeReward?.id ?? null,
      customer_name: customerName.trim(),
      customer_phone: customerPhone.trim(),
      customer_email: customerEmail.trim() || null,
      delivery_address: fullAddress,
      delivery_postcode: isPickup ? null : postcode.trim().toUpperCase(),
      customer_notes: customerNotes.trim() || null,
      order_type: fulfillmentMode,
      scheduled_for: scheduleMode === 'scheduled' ? scheduledFor : null,
    }
  }

  function onRewardRejected(msg: string) {
    if (activeReward && isRewardRejection(msg)) setSelectedReward(null)
  }

  return {
    // cart + display
    cartItems, deals, summary, hydrated,
    // money
    subtotal, displaySubtotal: summary.displaySubtotal, total,
    promoApplied, promoDiscount, autoPromo, autoDiscount,
    dealSaving: summary.dealSaving, dealsQuote, dealsBlocked,
    activeReward, rewardDiscount, dealsDiscount, displayedDealSaving,
    deliveryFee, baseDeliveryFee, freeDeliveryApplied,
    // fulfillment
    isPickup, fulfillmentMode, setFulfillmentMode,
    scheduleMode, setScheduleMode: handleScheduleModeChange, scheduledFor, setScheduledFor,
    scheduleSlots, storeClosedBanner, businessHours,
    // postcode
    postcode, handlePostcodeChange, validatePostcode,
    zone, zoneError, zoneLoading, handleFindAddress,
    addressLookupLoading, addressAutoFilled,
    // details
    customerName, setCustomerName, customerEmail, setCustomerEmail,
    customerPhone, setCustomerPhone, phoneError, setPhoneError,
    addressLine1, setAddressLine1, addressLine1Error, setAddressLine1Error,
    city, setCity, county, setCounty, customerNotes, setCustomerNotes,
    // promo + reward
    promoCode, setPromoCode, promoError, setPromoError, promoLoading,
    handleApplyPromo, handleSelectReward,
    // confirm + submit
    confirmDetails, setConfirmDetails, confirmDetailsError, setConfirmDetailsError,
    submitting, setSubmitting, submitError, setSubmitError,
    buildSubmission, onRewardRejected, isValidUKPhone,
  }
}

export type CheckoutState = ReturnType<typeof useCheckoutState>
