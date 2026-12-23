// One model behind every printed slip: the kitchen ticket, the customer receipt and
// the driver's dispatch receipt. They were three separate renderers walking
// `order_items` themselves, which is how a legacy order printed 29 ungrouped "1x"
// rows at £6.98 each while its deal block silently vanished.
//
// Pure: it reads rows and produces blocks. A renderer (HTML or ESC/POS) only decides
// typography, so the grouping rules can never drift between the screen and the paper.

import { buildPackingView, type PackingItem, type PackingLine, type PackingPack, type PackingView } from './packing-view'

export interface TicketItem extends PackingItem {
  /** What one box of this row's deal was sold at, when the order recorded it. */
  deal_unit_price?: number | null
}

/**
 * deal_id -> the price of one box, read off the rows. The column is written once per
 * deal line, so the first row that carries it is the price for all that deal's boxes.
 */
export function dealPricesOf(items: Pick<TicketItem, 'deal_id' | 'deal_unit_price'>[]): Record<string, number> {
  const prices: Record<string, number> = {}
  for (const item of items) {
    const id = item.deal_id
    if (!id || prices[id] !== undefined) continue
    const price = Number(item.deal_unit_price)
    if (Number.isFinite(price) && price > 0) prices[id] = price
  }
  return prices
}

export interface AppliedDeal {
  deal_id: string
  name: string
  type: string
  savings: number
  /** How many boxes this deal line sold, and what they cost together. Missing on older orders. */
  boxes?: number
  paid?: number
}

export interface TicketPack extends PackingPack {
  /** The deal's name from the order, so a slip reads "1x Variety Buckets 8pcs". */
  name: string
  /** This box's share of the deal's saving; boxes of one deal split it evenly. */
  saving: number
}

export interface TicketView {
  packs: TicketPack[]
  individuals: PackingView['individuals']
  customerNotes: string | null
  /** Total saved on the deals in this order. Display only: never subtracted from the total. */
  saving: number
  /** What the contents are worth on the menu: the subtotal before the deal saving. */
  itemsValue: number
}

export interface TicketOptions {
  customerNotes?: string | null
  /** deal_id -> the deal's name, from orders.applied_deals. */
  dealNames?: Record<string, string>
  /** deal_id -> what each box cost, carried from the cart line at checkout. */
  dealPrices?: Record<string, number>
  /**
   * Names, and what each deal line sold for. `applied_deals.savings` is deliberately not used: the engine matches
   * whichever deals it likes across the whole flat unit list (a 57-wing cart earns
   * deals the customer never built), so its figure is not the saving on the boxes
   * being printed. The saving here is what the order paid against the contents.
   */
  appliedDeals?: AppliedDeal[] | null
}

const round2 = (n: number) => Math.round(n * 100) / 100

export function buildTicket(items: TicketItem[], options: TicketOptions = {}): TicketView {
  // Grouping, merging and customisation labels all live in the packing view, so the
  // printed slip and the kitchen screen can never disagree about what is in a box.
  const view = buildPackingView(items, {
    customerNotes: options.customerNotes,
    dealPrices: options.dealPrices,
  })
  const applied = options.appliedDeals ?? []

  const packs: TicketPack[] = view.packs.map((pack) => {
    // `quantity` is how many of this deal the order holds; `linesValue` is every box's
    // contents, so one box is the value divided by the count.
    const boxes = Math.max(1, pack.quantity)
    const boxValue = pack.linesValue / boxes
    // paid === null means the order never recorded a price: no saving can be claimed.
    // Checkout records one entry per deal line, in the order the boxes are numbered, so a
    // line of several boxes is taken at what they cost together.
    const sold = applied.filter((d) => d.deal_id === pack.dealId)[(pack.instance ?? 1) - 1]
    const paid = sold?.paid
    const boxSaving = paid != null ? round2(Math.max(0, pack.linesValue - paid))
      : pack.paid === null ? 0 : round2(Math.max(0, boxValue - pack.paid / boxes))
    return {
      ...pack,
      quantity: sold?.boxes ?? pack.quantity,
      name: options.dealNames?.[pack.dealId]?.trim() || applied.find((d) => d.deal_id === pack.dealId)?.name?.trim() || 'Deal',
      saving: boxSaving,
    }
  })

  const saving = round2(packs.reduce((s, p) => s + p.saving, 0))

  return {
    packs,
    individuals: view.individuals,
    customerNotes: view.customerNotes,
    saving,
    itemsValue: round2(view.individuals.linesValue + packs.reduce((s, p) => s + p.linesValue, 0)),
  }
}

/** An order as the kitchen and dispatch boards load it, with the deal names it was sold under. */
export function orderTicket(order: {
  order_items: TicketItem[]
  applied_deals?: AppliedDeal[] | null
  customer_notes?: string | null
}): TicketView {
  return buildTicket(order.order_items, {
    customerNotes: order.customer_notes,
    dealPrices: dealPricesOf(order.order_items),
    appliedDeals: order.applied_deals,
  })
}

/**
 * The delivery and discount lines that take the items on a receipt to the total charged.
 * Orders placed before the fee was stored have it worked out from the total instead, which
 * cannot tell a discount from a free delivery, so they show no discount.
 */
export function receiptCharges({ itemsTotal, total, deliveryFee, pickup }: {
  /** The items after their deal savings. */
  itemsTotal: number
  total: number
  deliveryFee: number | string | null | undefined
  pickup: boolean
}): { delivery: number; discount: number } {
  if (!pickup && deliveryFee == null) return { delivery: round2(Math.max(0, total - itemsTotal)), discount: 0 }
  const delivery = pickup ? 0 : Number(deliveryFee)
  return { delivery, discount: round2(Math.max(0, itemsTotal + delivery - total)) }
}

/** Every line on a slip, packs first, for a renderer that wants one flat walk. */
export function ticketLines(ticket: TicketView): PackingLine[] {
  return [...ticket.packs.flatMap((p) => p.lines), ...ticket.individuals.lines]
}