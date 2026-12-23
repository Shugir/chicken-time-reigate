'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from '@/lib/supabase-browser'
import toast from 'react-hot-toast'
import { generateScheduleSlots, type ScheduleSlot } from '@/lib/utils/schedule-utils'
import type { BusinessHours, Holiday } from '@/lib/store-status'
import { ORDERING_PAUSED } from '@/lib/order-mode'
import { useFulfillment } from '@/lib/use-fulfillment'
import { isRewardRejection, rewardDiscountAmount, type CheckoutReward } from '@/lib/reward-checkout'
import { CART_CHANGED_EVENT, PENDING_DEALS_KEY, PROMO_PREFILL_KEY, loadCart, saveCart } from '@/lib/use-cart'
import { buildSummary } from '@/lib/checkout/summary'
import { capFoodDiscounts, checkoutTotal } from '@/components/checkout/checkout-total'
import { useVouchers } from '@/components/checkout/use-vouchers'
import { autofillFields, selectAddressContact } from '@/components/checkout/autofill'
import type { FlashDeal } from '@/lib/checkout/flash-deal'
import type { DealProblem } from '@/lib/checkout/deal-box'
import type { CartEntry } from '@/components/Cart/types'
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
  /** Set on a deal's rows: the deal they belong to. */
  deal_id?: string
}

/** One saved address, as /api/account/addresses returns it. */
export interface SavedAddress {
  id: string
  label: string
  recipient_name: string | null
  phone: string | null
  address_line1: string
  address_line2: string | null
  city: string
  county: string | null
  postcode: string
  delivery_notes: string | null
  is_default: boolean
}

export interface AddressBookResponse {
  contact: { full_name: string | null; phone: string | null; email: string | null }
  addresses: SavedAddress[]
}

export interface DeliveryZone {
  id: string
  postcode_prefix: string
  delivery_fee: number
  min_order_amount: number
  free_delivery_threshold: number | null
  is_active: boolean
}

export interface AppliedPromo {  code: string
  discount_type: 'flat' | 'percentage'
  discount_value: number
  discount_amount: number
}

export interface DealsQuote {
  /** Deals the server found from loose items. Empty for a cart with deal cards. */
  applied: { deal_id: string; name: string; savings: number }[]
  totalDiscount: number
  /** The menu rows behind those totals, so the saving can be reached without a second call. */
  menu?: MenuItem[]
  /** Deals in the basket that have gone, so the order would be refused. */
  problem?: DealProblem | null
}

const NO_DEALS: DealsQuote = { applied: [], totalDiscount: 0 }
const DEALS_PENDING = 'Checking your deals. Please try again in a moment.'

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
  vouchers?: { code: string; source: string }[]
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
  // The signed-in customer's address book, for the switcher and for autofill.
  const [signedIn, setSignedIn] = useState(false)
  const [savedAddresses, setSavedAddresses] = useState<SavedAddress[]>([])
  const [selectedAddressId, setSelectedAddressId] = useState<string | null>(null)
  // The account contact the API resolved (profile -> sign-up metadata -> last order), so
  // switching to an address that names nobody can still fill the name and phone.
  const [accountContact, setAccountContact] = useState<{ full_name: string | null; phone: string | null } | null>(null)
  /**
   * Whether this order's address joins the book. Defaults on for a signed-in customer
   * typing a new address; a saved address they picked is already in the book, so the
   * toggle is not shown. A guest is never asked, and nothing is saved for them.
   */
  const [saveAddress, setSaveAddress] = useState(true)
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState<string | null>(null)
  // The deals /api/checkout refused the order for.
  const [refusedDeals, setRefusedDeals] = useState<DealProblem | null>(null)

  const [promoCode, setPromoCode] = useState('')
  const [promoApplied, setPromoApplied] = useState<AppliedPromo | null>(null)
  const [promoError, setPromoError] = useState<string | null>(null)
  const [promoLoading, setPromoLoading] = useState(false)
  const [autoPromo, setAutoPromo] = useState<FlashDeal | null>(null)
  // Null until the server has answered, so nothing is priced or paid on a half-known total.
  const [quotedDeals, setQuotedDeals] = useState<DealsQuote | null>(null)
  const dealsQuote = quotedDeals ?? NO_DEALS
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
  const { mode: orderMode, fulfillment: fulfillmentMode, setFulfillment: setFulfillmentMode, refreshMode } = useFulfillment()
  const [scheduleMode, setScheduleMode] = useState<'asap' | 'scheduled'>('asap')
  const [scheduledFor, setScheduledFor] = useState('')
  const [businessHours, setBusinessHours] = useState<BusinessHours | null>(null)
  const [holidays, setHolidays] = useState<Holiday[] | null>(null)
  const [closedNow, setStoreClosedBanner] = useState<string | null>(null)
  const storeClosedBanner = orderMode === 'disabled' ? `${ORDERING_PAUSED}. Please check back soon.` : closedNow

  // Mirrors of the fields the one-shot autofill reads. The init effect runs once, but it
  // must see what the customer has typed by the moment the address book arrives.
  const nameRef = useRef('')
  const phoneRef = useRef('')
  const emailRef = useRef('')
  const postcodeRef = useRef('')
  const line1Ref = useRef('')
  const cityRef = useRef('')
  const countyRef = useRef('')
  const notesRef = useRef('')
  // Written in an effect, never during render. It runs on every keystroke, well before the
  // address-book fetch resolves, so the autofill always sees the latest typed values.
  useEffect(() => {
    nameRef.current = customerName
    phoneRef.current = customerPhone
    emailRef.current = customerEmail
    postcodeRef.current = postcode
    line1Ref.current = addressLine1
    cityRef.current = city
    countyRef.current = county
    notesRef.current = customerNotes
  }, [customerName, customerPhone, customerEmail, postcode, addressLine1, city, county, customerNotes])

  // Declared before the init effect so the one-shot autofill can check the saved
  // postcode without a ref. Its dependency list is empty, so the identity is stable.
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
      if (!cancelled) {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- see note above
        if (raw) setCartItems(JSON.parse(raw) as CartItem[])
        if (rawDeals) setDeals(JSON.parse(rawDeals) as PendingDeal[])
        if (prefill) setPromoCode(prefill.trim().toUpperCase())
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
      setSignedIn(true)
      // One request brings the contact and the whole address book. A guest never makes it
      // (no 401 noise in the console); a signed-in customer gets the default address
      // filled in and its postcode checked, so the delivery fee is already known.
      fetch('/api/account/addresses', { cache: 'no-store' })
        .then((r) => (r.ok ? r.json() : null))
        .then((data: AddressBookResponse | null) => {
          if (cancelled || !data) return
          const addresses = data.addresses ?? []
          setSavedAddresses(addresses)
          setAccountContact(data.contact)
          const preferred = addresses.find((a) => a.is_default) ?? addresses[0] ?? null
          if (preferred) setSelectedAddressId(preferred.id)

          // Only empty fields are written, so anything typed before this lands is kept.
          // The values are read from the refs below: this effect must not re-run (and
          // refetch) every time the customer types a character.
          const patch = autofillFields(
            {
              customerName: nameRef.current,
              customerPhone: phoneRef.current,
              customerEmail: emailRef.current,
              postcode: postcodeRef.current,
              addressLine1: line1Ref.current,
              city: cityRef.current,
              county: countyRef.current,
              customerNotes: notesRef.current,
            },
            { contact: data.contact, address: preferred },
          )
          if (patch.customerName !== undefined) setCustomerName(patch.customerName)
          if (patch.customerPhone !== undefined) setCustomerPhone(patch.customerPhone)
          if (patch.customerEmail !== undefined) setCustomerEmail(patch.customerEmail)
          if (patch.postcode !== undefined) setPostcode(patch.postcode)
          if (patch.addressLine1 !== undefined) setAddressLine1(patch.addressLine1)
          if (patch.city !== undefined) setCity(patch.city)
          if (patch.county !== undefined) setCounty(patch.county)
          if (patch.customerNotes !== undefined) setCustomerNotes(patch.customerNotes)

          // Run the delivery check straight away: no extra click for a returning customer.
          if (patch.postcode) {
            validatePostcode(patch.postcode.replace(/\s/g, '').toUpperCase())
          }
        })
        .catch(() => {})
    })

    return () => {
      cancelled = true
    }
  }, [validatePostcode])
  useEffect(() => {
    fetch('/api/store-settings')
      .then((r) => r.json())
      .then((d) => {
        if (d.business_hours) setBusinessHours(d.business_hours as BusinessHours)
        if (Array.isArray(d.holidays)) setHolidays(d.holidays as Holiday[])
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
  // A cart of loose items has no deal price in its subtotal, so a deal those items complete
  // is a real deduction with its own line, never the note.
  const looseCart = deals.length === 0
  const displayedDealSaving = looseCart ? 0 : dealsDiscount
  const looseDeals = looseCart ? dealsQuote.applied : []
  /** The food after every deal saving: what each other discount is worked out on. */
  const food = Math.round((summary.displaySubtotal - (looseCart ? dealsDiscount : 0)) * 100) / 100

  const dealsBlocked = dealsQuote.totalDiscount > 0
  const activeReward = dealsBlocked ? null : selectedReward
  const rewardDiscount = rewardDiscountAmount(activeReward, food)
  const baseDeliveryFee = zone ? Number(zone.delivery_fee) : 0
  const freeDeliveryApplied = !isPickup && (
    activeReward?.discount_type === 'free_delivery' || !!(
      zone?.free_delivery_threshold &&
      Number(zone.free_delivery_threshold) > 0 &&
      subtotal >= Number(zone.free_delivery_threshold)
    )
  )
  const deliveryFee = isPickup ? 0 : (freeDeliveryApplied ? 0 : baseDeliveryFee)
  const promoDiscount = promoApplied ? promoApplied.discount_amount : 0

  // The voucher is priced by the server on exactly these fields. A half-typed phone number
  // is left out: the check only needs a whole one, to recognise a first order.
  const voucherBasket = hydrated && orderMode && orderMode !== 'disabled' && cartItems.length > 0 ? JSON.stringify({
    items: cartItems,
    deals: deals.map((d) => ({ deal_id: d.deal_id, name: d.name, price: d.price, qty: d.qty })),
    order_type: fulfillmentMode,
    postcode: isPickup || !zone ? undefined : postcode.trim().toUpperCase(),
    customer_phone: isValidUKPhone(customerPhone) ? customerPhone.trim() : undefined,
    promo_code: promoApplied?.code,
    reward_promotion_id: activeReward?.id,
    scheduled_for: scheduleMode === 'scheduled' && scheduledFor ? scheduledFor : undefined,
  }) : null
  const voucher = useVouchers(voucherBasket)
  const quotes = voucher.vouchers.flatMap((v) => (v.quote ? [v.quote] : []))
  const foodVoucherPence = quotes.reduce((sum, q) => sum + (q.appliesTo === 'food' ? q.discountPence : 0), 0)
  const capped = capFoodDiscounts({
    food,
    promo: promoDiscount,
    // A reward replaces the flash deal, as it does in /api/checkout.
    flash: autoPromo && !activeReward ? autoPromo.discount_amount : 0,
    reward: rewardDiscount,
    voucher: foodVoucherPence / 100,
  })
  const autoDiscount = capped.flash
  // The server already caps these. While it re-checks a smaller basket, the old savings are cut to fit.
  const left = { food: Math.round(capped.voucher * 100), delivery: Math.round(deliveryFee * 100) }
  const voucherLines = quotes.map((q) => {
    const pence = Math.min(q.discountPence, left[q.appliesTo])
    left[q.appliesTo] -= pence
    return { code: q.code, title: q.title, discount: pence / 100 }
  })
  const voucherDiscount = Math.round(voucherLines.reduce((sum, l) => sum + l.discount, 0) * 100) / 100

  const total = checkoutTotal({
    displaySubtotal: food,
    dealsSaving: dealsDiscount,
    promoDiscount,
    autoDiscount,
    rewardDiscount,
    voucherDiscount,
    deliveryFee,
  })

  // ── Voucher / flash deal / deals quote ──────────────────────────────────────
  useEffect(() => {
    if (!quotedDeals || food <= 0) return
    let stale = false
    // Priced by the server on the deal prices shown, with the lookup /api/checkout charges from.
    fetch(`/api/auto-apply?subtotal=${food.toFixed(2)}`)
      .then((r) => r.json())
      .then((data) => { if (!stale) setAutoPromo(data.promo ?? null) })
      .catch(() => {})
    return () => { stale = true }
  }, [quotedDeals, food])

  useEffect(() => {
    if (cartItems.length === 0) return
    let stale = false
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
        match_loose: deals.length === 0,
        deals: deals.map((d) => ({ deal_id: d.deal_id, name: d.name })),
      }),
    })
      .then((r) => (r.ok ? r.json() : NO_DEALS))
      .catch(() => NO_DEALS)
      .then((data) => { if (!stale) setQuotedDeals(data as DealsQuote) })
    return () => { stale = true }
  }, [cartItems, deals])

  // ── Schedule slots ──────────────────────────────────────────────────────────
  // Derived from the store hours, so a memo rather than an effect: the only
  // state is the chosen time, which the mode handler seeds and the select edits.
  const scheduleSlots = useMemo<ScheduleSlot[]>(() => {
    if (scheduleMode !== 'scheduled' || !businessHours) return []
    return generateScheduleSlots(new Date(), businessHours, holidays)
  }, [scheduleMode, businessHours, holidays])

  // ── Actions ─────────────────────────────────────────────────────────────────

  function handlePostcodeChange(value: string) {
    setPostcode(value)
    if (debounceRef.current) clearTimeout(debounceRef.current)
    debounceRef.current = setTimeout(() => {
      validatePostcode(value.trim().replace(/\s/g, '').toUpperCase())
    }, 500)
  }

  // validatePostcode is declared above the init effect, so the autofill simply calls it.


  /**
   * Switch to one of the saved addresses: fill the fields, take that address's own
   * recipient (falling back to the account contact), and re-run the delivery check
   * straight away, so the fee badge is correct without another click.
   */
  function selectAddress(id: string) {
    const address = savedAddresses.find((a) => a.id === id)
    if (!address) return
    const who = selectAddressContact(accountContact, address)
    setSelectedAddressId(address.id)
    if (who.customerName) setCustomerName(who.customerName)
    if (who.customerPhone) setCustomerPhone(who.customerPhone)
    setPostcode(address.postcode)
    setAddressLine1(address.address_line1)
    setCity(address.city)
    setCounty(address.county ?? '')
    if (address.delivery_notes) setCustomerNotes(address.delivery_notes)
    if (debounceRef.current) clearTimeout(debounceRef.current)
    validatePostcode(address.postcode.replace(/\s/g, '').toUpperCase())
  }

  /**
   * "+ Use a different address": clear the saved address so the customer can type a new
   * one. Name, phone and email stay — those are the customer, not the address.
   */
  function useDifferentAddress() {
    setSelectedAddressId(null)
    setPostcode('')
    setAddressLine1('')
    setCity('')
    setCounty('')
    setZone(null)
    setZoneError(null)
  }

  // One direction only: a reward wins and clears the code, because the API
  // refuses an order carrying both.
  /** Seeds the first available time; the memo cannot write state itself. */
  function defaultSlotForScheduled(): string {
    if (!businessHours) return ''
    return generateScheduleSlots(new Date(), businessHours, holidays)[0]?.value ?? ''
  }

  function handleScheduleModeChange(mode: 'asap' | 'scheduled') {
    setScheduleMode(mode)
    setScheduledFor(mode === 'scheduled' ? defaultSlotForScheduled() : '')
  }

  function removePromo() {
    setPromoCode('')
    setPromoApplied(null)
    setPromoError(null)
  }

  /** Takes a deal the server will not sell out of the basket, here and on the menu pages. */
  function removeDeal(dealId: string) {
    const items = cartItems.filter((i) => i.deal_id !== dealId)
    const kept = deals.filter((d) => d.deal_id !== dealId)
    try {
      const cart = loadCart<CartEntry>(sessionStorage)
      saveCart(sessionStorage, Object.fromEntries(Object.entries(cart).filter(([, entry]) => entry.deal?.id !== dealId)))
      sessionStorage.setItem('pendingCart', JSON.stringify(items))
      sessionStorage.setItem(PENDING_DEALS_KEY, JSON.stringify(kept))
      // One pin per box, as the drawer writes them.
      sessionStorage.setItem('pendingPins', JSON.stringify(kept.flatMap((d) =>
        Array.from({ length: d.qty }, () => ({ item_ids: d.units.map((u) => u.item_id), price: d.price })))))
      window.dispatchEvent(new Event(CART_CHANGED_EVENT))
    } catch {
      // blocked storage: the basket on this page is still right
    }
    setRefusedDeals(null)
    setSubmitError(null)
    // Everything priced on the old basket waits for the new one.
    setQuotedDeals(null)
    if (promoApplied) {
      setPromoApplied(null)
      setPromoError('Your basket has changed. Please apply your code again.')
    }
    setCartItems(items)
    setDeals(kept)
  }

  function handleSelectReward(reward: CheckoutReward | null) {
    setSelectedReward(reward)
    if (reward) removePromo()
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
    if (!quotedDeals) { setPromoError(DEALS_PENDING); return }
    setPromoLoading(true)
    setPromoError(null)
    setPromoApplied(null)
    try {
      const res = await fetch(`/api/promotions?code=${encodeURIComponent(code)}&subtotal=${food.toFixed(2)}`)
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
    if (orderMode === 'disabled') { setSubmitError(ORDERING_PAUSED); return null }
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

    if (!quotedDeals) { setSubmitError(DEALS_PENDING); return null }
    if (voucher.checking) { setSubmitError('Checking your vouchers. Please try again in a moment.'); return null }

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
      ...(quotes.length > 0 ? { vouchers: voucher.vouchers.filter((v) => v.quote).map(({ code, source }) => ({ code, source })) } : {}),
      // Additive: only ever sent false, and only when a signed-in customer unticked it.
      ...(signedIn && !saveAddress ? { saveAddress: false } : {}),
    }
  }

  function onRewardRejected(msg: string) {
    if (activeReward && isRewardRejection(msg)) setSelectedReward(null)
  }

  return {
    // cart + display
    cartItems, deals, summary, hydrated,
    dealProblem: refusedDeals ?? dealsQuote.problem ?? null, setRefusedDeals, removeDeal,
    // money
    subtotal, displaySubtotal: summary.displaySubtotal, total,
    promoApplied, promoDiscount, autoPromo, autoDiscount,
    dealSaving: summary.dealSaving, dealsQuote, dealsBlocked,
    activeReward, rewardDiscount, dealsDiscount, displayedDealSaving, looseDeals,
    deliveryFee, baseDeliveryFee, freeDeliveryApplied,
    // fulfillment
    isPickup, fulfillmentMode, setFulfillmentMode, orderMode, refreshMode,
    scheduleMode, setScheduleMode: handleScheduleModeChange, scheduledFor, setScheduledFor,
    scheduleSlots, storeClosedBanner, businessHours,
    // postcode
    postcode, handlePostcodeChange, validatePostcode,
    zone, zoneError, zoneLoading, handleFindAddress,
    // address book (signed-in only; a guest sees an empty list and the plain fields)
    signedIn, savedAddresses, selectedAddressId, selectAddress, useDifferentAddress, saveAddress, setSaveAddress,
    addressLookupLoading, addressAutoFilled,
    // details
    customerName, setCustomerName, customerEmail, setCustomerEmail,
    customerPhone, setCustomerPhone, phoneError, setPhoneError,
    addressLine1, setAddressLine1, addressLine1Error, setAddressLine1Error,
    city, setCity, county, setCounty, customerNotes, setCustomerNotes,
    // promo + reward
    promoCode, setPromoCode, promoError, setPromoError, promoLoading,
    handleApplyPromo, handleSelectReward, removePromo,
    // voucher
    voucher, voucherBasket, voucherLines,
    // confirm + submit
    confirmDetails, setConfirmDetails, confirmDetailsError, setConfirmDetailsError,
    submitting, setSubmitting, submitError, setSubmitError,
    buildSubmission, onRewardRejected, isValidUKPhone,
  }
}

export type CheckoutState = ReturnType<typeof useCheckoutState>
