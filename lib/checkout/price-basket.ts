// Prices a whole basket from the database: lines, delivery and deal savings. Shared by
// POST /api/checkout, which charges it, and POST /api/vouchers/validate, which previews a
// voucher against it, so the two can never work from different totals.

import { supabaseAdmin } from '@/lib/supabase-admin'
import { matchDeals, isDealLive, type AppliedDeal, type Deal, type MenuItemLite } from '@/lib/deal-engine'
import { dealProblem, priceDealLine, samePrice, unavailableDeals, type DealProblem } from '@/lib/checkout/deal-box'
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
  /** What one box of this deal cost. From the browser it is only checked; priceBasket sets it. */
  deal_price?:   number
}

/** The cart's deal lines as the page shows them. Checked against the database, never charged. */
export interface PendingDeal { deal_id: string; name: string; price: number; qty: number }

export interface PricedBasket {
  ok: true
  items: CartItem[]
  subtotal: number
  /** Not ok when we do not deliver there, the zone minimum is not met, or no postcode yet. */
  delivery: ReturnType<typeof deliveryFeeFor>
  dealsDiscountValue: number
  /** One entry per deal line in the cart, or per match found in loose items. */
  appliedDeals: AppliedDeal[]
  /** One entry per deal line in the cart and per loose item line, in pence each, for vouchers. */
  voucherDeals: { dealId: string; pence: number; quantity: number }[]
  voucherItems: { menuItemId: string; unitPence: number; quantity: number }[]
}

/** The deals on now, at today's prices. Checkout charges from these and the page shows them. */
export async function loadLiveDeals(booster: PriceBooster | null, now: Date): Promise<Deal[]> {
  const { data } = await supabaseAdmin
    .from('deals')
    .select('id, type, name, config, is_active, available_from, available_until')
    .eq('is_active', true)
  return (data ?? []).filter((d) => isDealLive(d, now)).map((d) => boostDeal(d, booster, now) as Deal)
}

/** The cart line a row was built by: a deal's rows are priced together. */
const dealLineOf = (item: CartItem) => `${item.deal_id ?? ''}|${item.deal_line ?? ''}`

export async function priceBasket(input: {
  items: CartItem[]
  deals: PendingDeal[]
  orderType: string | undefined
  postcode: string | undefined
}): Promise<PricedBasket | ({ ok: false; error: string } & Partial<DealProblem>)> {
  const { items: rawItems } = input
  const pendingDeals = input.deals.filter(Boolean)
  // Availability guard: check items are still in stock.
  const itemIdsToCheck = rawItems.map(i => i.menu_item_id).filter((id): id is string => Boolean(id))
  type DbItem = PricingMenuRow & { is_available: boolean; sold_out_extras: string[] | null; category: string }
  let dbItems: DbItem[] = []
  // The same booster and clock the menu was shown with: every price below is boosted
  // here, once, so what Stripe charges is what the storefront displayed.
  const booster = await loadActiveBooster()
  const pricedAt = new Date()

  // A deal that is made up, switched off or outside its dates stops the order: its box price must
  // not be charged, and full menu price is not what the customer agreed to.
  const liveDeals = await loadLiveDeals(booster, pricedAt)
  const liveDealById = new Map(liveDeals.map((d) => [d.id, d]))
  const gone = unavailableDeals(
    [
      ...rawItems.filter((i) => i.deal_id != null || i.deal_line != null || i.deal_price != null).map(({ deal_id }) => ({ deal_id })),
      ...pendingDeals,
    ],
    (id) => liveDealById.has(id),
  )
  if (gone) return { ok: false, ...gone }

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

  const menuItemsById = new Map<string, MenuItemLite>(
    dbItems.map((m) => [m.id, { id: m.id, price: Number(m.price), category: m.category, is_available: m.is_available }]),
  )

  // A cart with deal boxes is priced from those boxes alone: the greedy matcher must not find a
  // second (bigger) deal inside the same units, which once turned an £85 family cart into a
  // £114.57 bill. Each box is priced here from the deal and the menu. The browser's own price only
  // says what the customer was shown, so any other price is refused, never charged or corrected.
  const lineRows = new Map<string, CartItem[]>()
  for (const item of priced.lines) {
    if (item.deal_id) lineRows.set(dealLineOf(item), [...(lineRows.get(dealLineOf(item)) ?? []), item])
  }
  const boxes = new Map<string, { deal: Deal; price: number; saving: number; boxes: number }>()
  const changed = new Map<string, string>()
  for (const [key, rows] of lineRows) {
    const deal = liveDealById.get(rows[0].deal_id!)!
    // A cart saved before rows carried their box's price has it on the deal only, where two
    // boxes of a deal can differ by their paid extras.
    const onRows = rows.map((r) => r.deal_price).filter((price) => price != null)
    const onDeal = pendingDeals.filter((d) => d.deal_id === deal.id && d.price != null).map((d) => [d.price])
    const shown = onRows.length > 0 || onDeal.length === 0 ? [onRows] : onDeal
    const box = shown.map((prices) => priceDealLine(deal, rows, menuItemsById, prices)).find(Boolean)
    if (box) boxes.set(key, { deal, ...box })
    else changed.set(deal.id, deal.name)
  }
  // The deal list is what the page shows as cards, so its prices must be those boxes' too.
  for (const { deal_id, price } of pendingDeals) {
    const sold = [...boxes.values()].filter(({ deal }) => deal.id === deal_id)
    if (price != null && sold.length > 0 && !sold.some((box) => samePrice(price, box.price))) {
      changed.set(deal_id, sold[0].deal.name)
    }
  }
  if (changed.size > 0) {
    return { ok: false, ...dealProblem('deal_changed', [...changed].map(([deal_id, name]) => ({ deal_id, name }))) }
  }
  const items = priced.lines.map((item) => ({ ...item, deal_price: boxes.get(dealLineOf(item))?.price }))

  const loose = boxes.size > 0 ? null : matchDeals(
    items.map((i) => ({ menu_item_id: i.menu_item_id, quantity: i.quantity })),
    liveDeals,
    menuItemsById,
  )
  const rawDealsDiscountValue = loose?.totalDiscount ?? [...boxes.values()].reduce((sum, box) => sum + box.saving, 0)
  const appliedDeals: PricedBasket['appliedDeals'] = loose?.applied
    ?? [...boxes.values()].map(({ deal, price, boxes: sold }) => ({
      deal_id: deal.id, name: deal.name, type: 'bundle', savings: 0, boxes: sold, paid: Math.round(price * sold * 100) / 100,
    }))

  // Cap deals savings at subtotal, same as the promo discount below — deals
  // and other discounts stack, so each individual source must be bounded
  // to avoid an unbounded combined discount driving the order total negative.
  const dealsDiscountValue = Math.min(rawDealsDiscountValue, subtotal)

  // What a voucher for chosen deals or items is taken off.
  const voucherDeals = [...boxes.values()].map(({ deal, price, boxes: sold }) => ({ dealId: deal.id, pence: Math.round(price * 100), quantity: sold }))
  const voucherItems = items.flatMap((i) =>
    i.deal_id || !i.menu_item_id ? [] : [{ menuItemId: i.menu_item_id, unitPence: Math.round(i.price * 100), quantity: i.quantity }])

  return {
    ok: true, items, subtotal, delivery: serverDeliveryFee, dealsDiscountValue, appliedDeals, voucherDeals, voucherItems,
  }
}
