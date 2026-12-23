export type DealType = 'bogo' | 'bundle' | 'order_discount'

export interface MenuItemLite {
  id: string
  price: number
  category: string
  is_available: boolean
}

export interface DealCartItem {
  menu_item_id?: string
  quantity: number
}

export interface Deal {
  id: string
  type: DealType
  name: string
  config: unknown
  is_active: boolean
}

export interface AppliedDeal {
  deal_id: string
  name: string
  type: DealType
  savings: number
  /** How many times the deal was sold here, and what its items came to in all, after the saving. */
  boxes: number
  paid: number
}

interface Ref {
  category?: string
  item_ids?: string[]
}

export interface BogoConfig {
  buy: Ref & { qty: number }
  get: Ref & { qty: number; discount: 'free' | { percent: number } }
}

export interface BundleSlot {
  label: string
  min_qty: number
  max_qty: number
  item_ids: string[]
  category?: string
}

/** Paid add-ons offered on a bundle popup; ordinary menu items sold at their normal price. */
export interface BundleUpgrades {
  label?: string
  item_ids: string[]
}

export interface BundleConfig {
  groups: BundleSlot[]
  price: number
  price_type?: 'fixed' | 'percent'
  discount_percent?: number
  upgrades?: BundleUpgrades
}

export interface OrderDiscountConfig {
  scope: 'order' | 'category'
  category?: string
  min_subtotal?: number
  discount: { type: 'percent' | 'amount'; value: number }
}

interface Unit {
  menu_item_id: string
  category: string
  price: number
  consumed: boolean
  lockedFromItemDeals: boolean
}

function round2(n: number): number {
  return Math.round(n * 100) / 100
}

export function isDealLive(
  deal: { is_active: boolean; available_from?: string | null; available_until?: string | null },
  now: Date = new Date(),
): boolean {
  if (!deal.is_active) return false
  if (deal.available_from && now < new Date(deal.available_from)) return false
  if (deal.available_until && now > new Date(deal.available_until)) return false
  return true
}

/**
 * Normalizes category strings for comparison. `menu_items.category` values
 * aren't 100% reliably normalized in live data (see app/order/page.tsx's
 * defensive `.toLowerCase()` category comparisons), so every category match
 * in this engine goes through this helper rather than `===` directly.
 */
const normCategory = (s: string) => s.trim().toLowerCase()

// Hard cap on units expanded per cart line — a cart item claiming an absurd
// quantity (e.g. via a tampered client request) must not be able to blow up
// memory/CPU in this pure, unauthenticated-reachable matching engine.
const MAX_UNITS_PER_LINE = 99

/**
 * True if the item belongs to a bundle slot: listed in `item_ids`, OR the slot
 * has a `category` and the item's category matches it (same normalization as
 * the BOGO branch, so new items in a category are picked up automatically).
 * `item_ids` may be missing/empty on category-only slots.
 */
export function inSlot(
  slot: Pick<BundleSlot, 'item_ids' | 'category'>,
  item: { id: string; category: string },
): boolean {
  if (slot.item_ids?.includes(item.id)) return true
  return Boolean(slot.category) && normCategory(item.category) === normCategory(slot.category!)
}

/** What the customer pays for the picked items: fixed price, or percent off their sum. */
export function bundleTotal(
  cfg: Pick<BundleConfig, 'price' | 'price_type' | 'discount_percent'>,
  itemsSum: number,
): number {
  if (cfg.price_type === 'percent') return round2(itemsSum * (1 - (cfg.discount_percent ?? 0) / 100))
  return cfg.price
}

function matchesRef(unit: Unit, ref: Ref): boolean {
  if (ref.item_ids && ref.item_ids.length > 0) return ref.item_ids.includes(unit.menu_item_id)
  if (ref.category) return normCategory(unit.category) === normCategory(ref.category)
  return false
}

function sameRef(a: Ref, b: Ref): boolean {
  if (a.item_ids && b.item_ids) {
    return a.item_ids.length === b.item_ids.length && a.item_ids.every((id) => b.item_ids!.includes(id))
  }
  return Boolean(a.category) && a.category === b.category
}

function priceAfterDiscount(price: number, discount: 'free' | { percent: number }): number {
  return discount === 'free' ? price : price * (discount.percent / 100)
}

interface ItemDealMatch { savings: number; consume: Unit[]; lock: Unit[]; boxes: number }

function evaluateItemDeal(deal: Deal, available: Unit[]): ItemDealMatch | null {
  if (deal.type === 'bogo') {
    const cfg = deal.config as BogoConfig
    const buyPool = available.filter((u) => matchesRef(u, cfg.buy))
    const getPool = available.filter((u) => matchesRef(u, cfg.get))

    if (sameRef(cfg.buy, cfg.get)) {
      const groupSize = cfg.buy.qty + cfg.get.qty
      const applications = Math.floor(buyPool.length / groupSize)
      if (applications < 1) return null
      const sorted = [...buyPool].sort((a, b) => b.price - a.price)
      const getUnits = sorted.slice(0, applications * cfg.get.qty)
      const buyUnits = sorted.slice(applications * cfg.get.qty, applications * groupSize)
      const savings = getUnits.reduce((s, u) => s + priceAfterDiscount(u.price, cfg.get.discount), 0)
      return savings > 0 ? { savings, consume: getUnits, lock: buyUnits, boxes: applications } : null
    }

    // Buy and get item lists can partly overlap (e.g. buy [A,B], get [B,C]), so a
    // unit must never serve both roles: reserve the get units first, then require
    // enough of the remaining buy pool. Try the most applications first.
    const getSorted = [...getPool].sort((a, b) => b.price - a.price)
    for (let applications = Math.floor(getPool.length / cfg.get.qty); applications >= 1; applications--) {
      const getUnits = getSorted.slice(0, applications * cfg.get.qty)
      const buyUnits = buyPool
        .filter((u) => !getUnits.includes(u))
        .sort((a, b) => b.price - a.price)
        .slice(0, applications * cfg.buy.qty)
      if (buyUnits.length < applications * cfg.buy.qty) continue
      const savings = getUnits.reduce((s, u) => s + priceAfterDiscount(u.price, cfg.get.discount), 0)
      return savings > 0 ? { savings, consume: [...getUnits, ...buyUnits], lock: [], boxes: applications } : null
    }
    return null
  }

  if (deal.type === 'bundle') {
    const cfg = deal.config as BundleConfig
    const consume: Unit[] = []
    let sum = 0
    for (const group of cfg.groups) {
      const pool = available
        .filter((u) => !consume.includes(u) && inSlot(group, { id: u.menu_item_id, category: u.category }))
        .sort((a, b) => b.price - a.price)
      if (pool.length < group.min_qty) return null
      // One "set" is min_qty per slot, not max_qty (see the bundle test above): the recipe that
      // repeats until the picks run out is the required make-up, and leftovers pay full price.
      const picked = pool.slice(0, group.min_qty)
      picked.forEach((u) => { consume.push(u); sum += u.price })
    }
    const savings = sum - bundleTotal(cfg, sum)
    return savings > 0 ? { savings, consume, lock: [], boxes: 1 } : null
  }

  return null
}

/** The order a cart line should be charged at: its built deal if it has one. */
export interface PinnedPrice {
  /** Every unit row the line expanded into, so the engine only sees those. */
  item_ids: string[]
  /** What the customer agreed to pay for this line. */
  price: number
  /**
   * The deal this line was built from, as the server has it. When given, the line's
   * discount never exceeds what the engine itself grants those units, so a client box
   * price (stale, tampered, or one box's price sent for a line of several) cannot buy
   * a bigger saving than the deal offers.
   */
  deal?: Deal
}

/**
 * The discount to charge when the cart names what each deal line costs.
 *
 * The matcher is greedy across the whole flat unit list, which is right for a menu but
 * wrong for a cart: it will find any deal the units complete — a 57-wing basket earns
 * "60 WINGS" and two wraps earn a burger combo the customer never chose. Those deals are
 * already in the catalog's price, so charging them on top is a double discount, and it
 * comes out as an arbitrarily different bill (one £85 cart quoted £114.57 of discounts,
 * then charged £114.57).
 *
 * So when the cart says what each deal line costs, that is the only discount to apply:
 * the worth of the line's own units minus the price it was built at. A cart that names
 * no deal has no pins and is priced by the menu, exactly as before — a cart of loose
 * wings that completes a deal still gets it.
 */
export function pinnedCartDiscount(
  cartItems: { menu_item_id?: string; quantity: number }[],
  pins: (PinnedPrice | null | undefined)[],
  menuItemsById: Map<string, MenuItemLite>,
  activeDeals: Deal[] = [],
): number {
  const pinned = pins.filter((p): p is PinnedPrice => Boolean(p && p.item_ids.length > 0))
  if (pinned.length === 0) {
    return matchDeals(cartItems, activeDeals, menuItemsById).totalDiscount
  }

  // A menu item can sit inside more than one box (a side of fries in two different deals),
  // and the flat unit rows cannot say which box consumes which portion. Budget the units
  // across the whole cart so the same portion is never discounted twice; on every real
  // cart this is at least the sum of the pins, so nothing is lost from the figures below.
  const remaining = new Map<string, number>()
  for (const item of cartItems) {
    if (!item.menu_item_id) continue
    remaining.set(item.menu_item_id, (remaining.get(item.menu_item_id) ?? 0) + Math.max(0, Math.floor(item.quantity) || 0))
  }

  let discount = 0
  for (const pin of pinned) {
    let worth = 0
    for (const id of pin.item_ids) {
      const item = menuItemsById.get(id)
      if (!item || !item.is_available) continue
      // The cart's own unit count is the authority: a pin naming a unit the cart does not
      // hold cannot be worth anything.
      const left = remaining.get(id) ?? 0
      if (left <= 0) continue
      worth += item.price
      remaining.set(id, left - 1)
    }
    const claimed = Math.max(0, worth - pin.price)
    discount += pin.deal
      ? Math.min(claimed, matchDeals(pin.item_ids.map((id) => ({ menu_item_id: id, quantity: 1 })), [pin.deal], menuItemsById).totalDiscount)
      : claimed
  }
  return round2(discount)
}

/**
 * Pure matching engine. Runs item-consuming deals (bogo/bundle) greedily
 * by best marginal savings first, then applies the single best
 * order_discount deal (if any) against whatever subtotal remains.
 *
 * For a cart that names its own deal lines use `pinnedCartDiscount` above: this greedy
 * pass will happily find a different (often bigger) deal the units happen to complete.
 *
 * ponytail: greedy best-marginal-savings, not an exhaustive search over all
 * deal combinations — correct/tied-optimal at realistic scale (a handful of
 * concurrent deals, single-digit cart lines). Revisit if the deal catalog
 * grows past ~20 concurrently active deals.
 */
export function matchDeals(
  cartItems: DealCartItem[],
  activeDeals: Deal[],
  menuItemsById: Map<string, MenuItemLite>,
): { applied: AppliedDeal[]; totalDiscount: number } {
  const units: Unit[] = []
  for (const item of cartItems) {
    if (!item.menu_item_id) continue
    const db = menuItemsById.get(item.menu_item_id)
    if (!db || !db.is_available) continue
    // Clamp: a single cart line can never expand to more than MAX_UNITS_PER_LINE
    // units regardless of what quantity the client claims (DoS guard — this
    // engine is reachable from the public, unauthenticated /api/deals/quote).
    const qty = Math.min(Math.max(0, Math.floor(item.quantity) || 0), MAX_UNITS_PER_LINE)
    for (let i = 0; i < qty; i++) {
      units.push({ menu_item_id: db.id, category: db.category, price: db.price, consumed: false, lockedFromItemDeals: false })
    }
  }

  const originalSubtotal = units.reduce((s, u) => s + u.price, 0)
  const applied: AppliedDeal[] = []
  let totalDiscount = 0

  const itemDeals = activeDeals.filter((d) => d.is_active && d.type !== 'order_discount')
  const orderDeals = activeDeals.filter((d) => d.is_active && d.type === 'order_discount')

  for (;;) {
    const available = units.filter((u) => !u.consumed && !u.lockedFromItemDeals)
    let best: (ItemDealMatch & { deal: Deal }) | null = null

    for (const deal of itemDeals) {
      let result: ItemDealMatch | null = null
      try {
        result = evaluateItemDeal(deal, available)
      } catch (err) {
        // A malformed deal config must not take down matching for every
        // other (valid) deal in this catalog — skip it and keep going.
        console.error(`deal-engine: deal ${deal.id} (${deal.name}) threw during evaluation, skipping`, err)
        continue
      }
      if (result && result.savings > 0 && (!best || result.savings > best.savings)) {
        best = { deal, ...result }
      }
    }

    if (!best) break
    best.consume.forEach((u) => { u.consumed = true })
    best.lock.forEach((u) => { u.lockedFromItemDeals = true })
    const worth = [...best.consume, ...best.lock].reduce((s, u) => s + u.price, 0)
    applied.push({
      deal_id: best.deal.id, name: best.deal.name, type: best.deal.type, savings: round2(best.savings),
      boxes: best.boxes, paid: round2(worth - best.savings),
    })
    totalDiscount += best.savings
  }

  const remaining = units.filter((u) => !u.consumed)
  let bestOrderDeal: { deal: Deal; savings: number; poolSum: number } | null = null
  for (const deal of orderDeals) {
    const cfg = deal.config as OrderDiscountConfig
    if (cfg.min_subtotal && originalSubtotal < cfg.min_subtotal) continue
    const pool = cfg.scope === 'category'
      ? remaining.filter((u) => normCategory(u.category) === normCategory(cfg.category ?? ''))
      : remaining
    if (pool.length === 0) continue
    const poolSum = pool.reduce((s, u) => s + u.price, 0)
    const savings = cfg.discount.type === 'percent'
      ? poolSum * (cfg.discount.value / 100)
      : Math.min(cfg.discount.value, poolSum)
    if (savings > 0 && (!bestOrderDeal || savings > bestOrderDeal.savings)) {
      bestOrderDeal = { deal, savings, poolSum }
    }
  }
  if (bestOrderDeal) {
    applied.push({
      deal_id: bestOrderDeal.deal.id,
      name: bestOrderDeal.deal.name,
      type: 'order_discount',
      savings: round2(bestOrderDeal.savings),
      boxes: 1,
      paid: round2(bestOrderDeal.poolSum - bestOrderDeal.savings),
    })
    totalDiscount += bestOrderDeal.savings
  }

  return { applied, totalDiscount: round2(totalDiscount) }
}
