// Prices a whole basket from the database: lines, delivery and deal savings. Shared by
// POST /api/checkout, which charges it, and POST /api/vouchers/validate, which previews a
// voucher against it, so the two can never work from different totals.

import { supabaseAdmin } from '@/lib/supabase-admin'
import { matchDeals, pinnedCartDiscount, isDealLive, type Deal, type MenuItemLite } from '@/lib/deal-engine'
import { priceCartLines, deliveryFeeFor, type PricingMenuRow } from '@/lib/checkout-pricing'
import { boostDeal, boostMenuRow, type PriceBooster } from '@/lib/pricing/price-booster'
import { loadActiveBooster } from '@/lib/pricing/price-booster-server'
import type { SelectedExtra } from '@/lib/order-modifiers'

export interface CartItem {
  menu_item_id?: string
  name:          string
  price:         number      // unit price already including extras
  quantity:      number
  totalPrice:    number      // price × quantity
  spicy_level?:  string
  extras:        SelectedExtra[]
  removals:      string[]
  additions?:    string[]
  notes?:        string      // free-text only
  /** Set on a deal's rows: the deal, and the cart line that built this box. */
  deal_id?:      string
  deal_line?:    string
  /** Which box of this deal this row belongs to (1, 2, …), numbered per cart line. */
  deal_instance?: number
  /** What one box of this deal cost. Additive: lets the receipt print the saving. */
  deal_price?:   number
}

/** The cart's deal lines, for display and the box price. */
export interface PendingDeal { deal_id: string; name: string; price: number; qty: number }

export interface PricedBasket {
  ok: true
  items: CartItem[]
  subtotal: number
  /** Not ok when we do not deliver there, the zone minimum is not met, or no postcode yet. */
  delivery: ReturnType<typeof deliveryFeeFor>
  dealsDiscountValue: number
  appliedDeals: { deal_id: string; name: string; type: string; savings: number }[]
  /** One entry per live deal in the cart and per loose item, in pence, for vouchers. */
  voucherDeals: { dealId: string; pence: number }[]
  voucherItems: { menuItemId: string; unitPence: number }[]
}

/** The deals on now, at today's prices. Checkout charges from these and the page shows them. */
export async function loadLiveDeals(booster: PriceBooster | null, now: Date): Promise<Deal[]> {
  const { data } = await supabaseAdmin
    .from('deals')
    .select('id, type, name, config, is_active, available_from, available_until')
    .eq('is_active', true)
  return (data ?? []).filter((d) => isDealLive(d, now)).map((d) => boostDeal(d, booster, now) as Deal)
}

export async function priceBasket(input: {
  items: CartItem[]
  deals: PendingDeal[]
  orderType: string | undefined
  postcode: string | undefined
}): Promise<PricedBasket | { ok: false; error: string }> {
  const { items: rawItems, deals: pendingDeals } = input
  // Availability guard: check items are still in stock.
  const itemIdsToCheck = rawItems.map(i => i.menu_item_id).filter((id): id is string => Boolean(id))
  type DbItem = PricingMenuRow & { is_available: boolean; sold_out_extras: string[] | null; category: string }
  let dbItems: DbItem[] = []
  // The same booster and clock the menu was shown with: every price below is boosted
  // here, once, so what Stripe charges is what the storefront displayed.
  const booster = await loadActiveBooster()
  const pricedAt = new Date()
  if (itemIdsToCheck.length > 0) {
    const { data } = await supabaseAdmin
      .from('menu_items')
      .select('id, name, is_available, sold_out_extras, price, category, spicy_levels, extras, add_ons, drinks_regular, drinks_large, dips, sides, fries_regular, fries_large, other_extras, extra_ingredients, modifier_free_counts')
      .in('id', itemIdsToCheck)
    dbItems = ((data ?? []) as DbItem[]).map((row) => boostMenuRow(row, booster, pricedAt))
    const dbMap = new Map(dbItems.map(r => [r.id, r]))
    for (const item of rawItems) {
      if (!item.menu_item_id) continue
      const db = dbMap.get(item.menu_item_id)
      if (!db) continue
      if (!db.is_available) {
        return { ok: false, error: `Sorry, ${db.name} just sold out. Please remove it from your cart to continue.` }
      }
      const soldOutExtras: string[] = db.sold_out_extras ?? []
      if (soldOutExtras.length > 0) {
        const blockedExtra = (item.extras ?? []).find(e => soldOutExtras.includes(e.name))
        if (blockedExtra) {
          return { ok: false, error: `Sorry, ${blockedExtra.name} is no longer available as an extra on ${db.name}. Please update your order.` }
        }
      }
    }
  }

  // Every charged amount comes from the database, not the request body.
  const priced = priceCartLines(rawItems, new Map(dbItems.map(r => [r.id, r])))
  if (!priced.ok) {
    return { ok: false, error: priced.error }
  }
  const items = priced.lines
  const subtotal = priced.subtotal

  const { data: deliveryZones } = await supabaseAdmin
    .from('delivery_zones')
    .select('postcode_prefix, delivery_fee, min_order_amount, free_delivery_threshold')
    .eq('is_active', true)
  const serverDeliveryFee = deliveryFeeFor({
    orderType: input.orderType,
    postcode: input.postcode,
    zones: deliveryZones ?? [],
    subtotal,
  })

  const liveDeals = await loadLiveDeals(booster, pricedAt)
  const liveDealById = new Map(liveDeals.map((d) => [d.id, d]))

  const menuItemsById = new Map<string, MenuItemLite>(
    dbItems.map((m) => [m.id, { id: m.id, price: Number(m.price), category: m.category, is_available: m.is_available }]),
  )

  // What each deal line costs is fixed by the cart that built it: a box was priced when
  // the customer filled it, and the greedy matcher must not find a second (bigger) deal
  // inside the same units afterwards. That double discount is what turned an £85 family
  // cart into a £114.57 bill. Relevant deals are named here, so a cart that settles on
  // a deal the menu offers on its own also refuses a reward.
  const boxPrice = new Map<string, number>()
  for (const deal of pendingDeals) {
    if (typeof deal?.deal_id === 'string' && Number.isFinite(Number(deal?.price))) {
      boxPrice.set(deal.deal_id, Number(deal.price))
    }
  }
  // One box's price per cart line, as two boxes of a deal can differ by their paid extras. That
  // price includes the extras, but the saving is on the dishes alone, so they come back off it:
  // left in, they were charged once in the subtotal and again as a smaller saving.
  const linePrice = new Map<string, number>()
  const lineExtras = new Map<string, number>()
  const lineUnits = new Map<string, string[]>()
  for (const item of priced.lines) {
    if (!item.deal_id) continue
    const key = `${item.deal_id}|${item.deal_line ?? ''}`
    const list = lineUnits.get(key) ?? []
    for (let n = 0; n < item.quantity; n++) if (item.menu_item_id) list.push(item.menu_item_id)
    lineUnits.set(key, list)
    if (Number.isFinite(item.deal_price)) linePrice.set(key, Number(item.deal_price))
    const menuPrice = menuItemsById.get(item.menu_item_id ?? '')?.price ?? item.price
    lineExtras.set(key, (lineExtras.get(key) ?? 0) + item.totalPrice - menuPrice * item.quantity)
  }
  const pins = [...lineUnits.entries()].flatMap(([key, item_ids]) => {
    const dealId = key.split('|')[0]
    if (!boxPrice.has(dealId)) return []
    const price = Math.max(0, (linePrice.get(key) ?? boxPrice.get(dealId)!) - (lineExtras.get(key) ?? 0))
    return [{ item_ids, price, deal: liveDealById.get(dealId) }]
  })
  if (pins.length === 0) {
    for (const item of priced.lines) {
      if (!item.deal_id || !item.menu_item_id) continue
      const price = boxPrice.get(item.deal_id)
      if (price === undefined) continue
      const units = Array.from({ length: item.quantity }, () => item.menu_item_id as string)
      pins.push({ item_ids: units, price, deal: liveDealById.get(item.deal_id) })
    }
  }
  const rawDealsDiscountValue = pinnedCartDiscount(
    items.map((i) => ({ menu_item_id: i.menu_item_id, quantity: i.quantity })),
    pins,
    menuItemsById,
    liveDeals,
  )
  const appliedDeals: { deal_id: string; name: string; type: string; savings: number }[] =
    pins.length > 0
      ? pendingDeals
          .filter((d) => boxPrice.has(d.deal_id))
          .map((d) => ({ deal_id: d.deal_id, name: d.name, type: 'bundle', savings: 0 }))
      : matchDeals(
          items.map((i) => ({ menu_item_id: i.menu_item_id, quantity: i.quantity })),
          liveDeals,
          menuItemsById,
        ).applied

  // Cap deals savings at subtotal, same as the promo discount below — deals
  // and other discounts stack, so each individual source must be bounded
  // to avoid an unbounded combined discount driving the order total negative.
  const dealsDiscountValue = Math.min(rawDealsDiscountValue, subtotal)

  // What a deal voucher is taken off: the box's sale price, but never more than its contents
  // cost here, because the box price comes from the browser. Only live deals count.
  const boxes = new Map<string, { dealId: string; worth: number }>()
  for (const item of items) {
    if (!item.deal_id || !liveDealById.has(item.deal_id)) continue
    const key = `${item.deal_id}|${item.deal_line ?? ''}|${item.deal_instance ?? ''}`
    const box = boxes.get(key) ?? { dealId: item.deal_id, worth: 0 }
    box.worth += item.totalPrice
    boxes.set(key, box)
  }
  const voucherDeals = [...boxes.values()].map(({ dealId, worth }) => ({
    dealId, pence: Math.max(0, Math.round(Math.min(boxPrice.get(dealId) ?? worth, worth) * 100)),
  }))
  const voucherItems = items.flatMap((i) =>
    i.deal_id || !i.menu_item_id ? [] : [{ menuItemId: i.menu_item_id, unitPence: Math.round(i.price * 100) }])

  return {
    ok: true, items, subtotal, delivery: serverDeliveryFee, dealsDiscountValue, appliedDeals, voucherDeals, voucherItems,
  }
}
