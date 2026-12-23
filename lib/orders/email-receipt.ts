// The receipt inside the order confirmation email: what was ordered, then every step from
// the food subtotal to the total paid. Items and deal boxes come from the same ticket model
// as the printed receipt and the kitchen ticket. All money is in pence.
//
// Pure: the rows are read in lib/checkout/confirmation-email.ts and drawn in lib/email.ts.

import { formatVoucherCode } from '@/lib/vouchers/code'
import type { PackingLine } from './packing-view'
import { orderTicket, type AppliedDeal, type TicketItem } from './ticket-model'

export interface ReceiptOrderRow {
  total_amount: number | string
  /** What delivery cost after any delivery voucher. Missing on older orders. */
  delivery_fee?: number | string | null
  order_type?: string | null
  promo_code_used?: string | null
  /** Promo code, food vouchers and flash deal together. Deal savings and rewards are not in it. */
  discount_applied?: number | string | null
  points_redeemed?: number | null
  applied_deals?: AppliedDeal[] | null
  order_items?: TicketItem[] | null
}

/** Discount details kept outside the order row. Any that could not be loaded are left empty. */
export interface ReceiptSources {
  vouchers: { code: string; title: string; pence: number; delivery: boolean }[]
  /** The promotion behind `promo_code_used`. */
  promo: { promo_type: string; discount_type: string; discount_value: number | string } | null
  reward: { title: string; discount_type: string } | null
}

export interface ReceiptContent {
  quantity: number
  name: string
  /** Sauces, options, upgrades, removals and notes. */
  details: string[]
}

export interface OrderReceipt {
  lines: (ReceiptContent & { pence: number; contents: ReceiptContent[] })[]
  subtotalPence: number
  discounts: { label: string; pence: number }[]
  /** Null for a collection, or when an older order never recorded a fee. */
  delivery: { label: string; pence: number } | null
  /** Anything charged that the saved rows do not explain, so the receipt always adds up. */
  otherPence: number
  totalPence: number
  pickup: boolean
}

const toPence = (pounds: number | string | null | undefined) => Math.round(Number(pounds ?? 0) * 100)
const sum = (rows: { pence: number }[]) => rows.reduce((total, r) => total + r.pence, 0)

/** One quantity in front of a name: "1x Chicken Strip ×8" is 8 of "Chicken Strip". */
function counted(raw: string, quantity: number): { quantity: number; name: string } {
  const [, before, name, after] = /^(?:(\d+)\s*[x×]\s+)?(.*?)(?:\s+[x×]\s*(\d+))?$/i.exec(raw.trim()) ?? []
  return name ? { quantity: quantity * Number(before ?? 1) * Number(after ?? 1), name } : { quantity, name: raw.trim() || 'Item' }
}

function contentOf(line: PackingLine): ReceiptContent {
  const options = line.customisations.map((label) => {
    if (!label.startsWith('+ ')) return label
    const { quantity, name } = counted(label.slice(2), 1)
    return quantity > 1 ? `+ ${quantity}× ${name}` : `+ ${name}`
  })
  return { ...counted(line.name, line.quantity), details: line.notes ? [...options, line.notes] : options }
}

/** The promo code and flash deal, which the order saves as one figure with the food vouchers. */
function promotionLines(order: ReceiptOrderRow, { vouchers, promo }: ReceiptSources, foodPence: number): OrderReceipt['discounts'] {
  const pence = toPence(order.discount_applied) - sum(vouchers.filter((v) => !v.delivery))
  if (pence <= 0) return []
  const code = order.promo_code_used?.trim()
  if (!code) return [{ label: 'Discount', pence }]
  // Checkout saves the voucher codes here when no promo code was used.
  if (/^\d{4}-\d{4}-\d{4}/.test(code)) return [{ label: vouchers.length > 0 ? 'Flash deal' : `Voucher: ${code}`, pence }]
  if (code === 'Flash deal' || promo?.promo_type === 'AUTO_APPLY') return [{ label: 'Flash deal', pence }]
  const worth = !promo ? pence
    : promo.discount_type === 'percentage' ? Math.round((foodPence * Number(promo.discount_value)) / 100)
    : toPence(promo.discount_value)
  const promoPence = Math.min(pence, worth)
  return [{ label: `Promo code: ${code}`, pence: promoPence }, { label: 'Flash deal', pence: pence - promoPence }].filter((d) => d.pence > 0)
}

export function buildOrderReceipt(order: ReceiptOrderRow, sources: ReceiptSources): OrderReceipt {
  const { vouchers, reward } = sources
  const applied = order.applied_deals ?? []
  const pickup = order.order_type === 'pickup'
  const totalPence = toPence(order.total_amount)
  const ticket = orderTicket({ order_items: order.order_items ?? [], applied_deals: applied })

  const lines: OrderReceipt['lines'] = [
    ...ticket.packs.map((pack) => ({
      quantity: pack.quantity, name: pack.name, pence: toPence(pack.linesValue - pack.saving), details: [], contents: pack.lines.map(contentOf),
    })),
    ...ticket.individuals.lines.map((line) => ({ ...contentOf(line), pence: toPence(line.lineTotal), contents: [] })),
  ]
  const subtotalPence = sum(lines)
  if (lines.length === 0) return { lines, subtotalPence, discounts: [], delivery: null, otherPence: 0, totalPence, pickup }

  // Deal boxes are already priced after their saving. Only loose items that happened to make
  // a deal have theirs taken off separately.
  const dealSavings = ticket.packs.length > 0 ? [] : applied
    .filter((d) => d.savings > 0)
    .map((d) => ({ label: `Deal saving: ${d.name?.trim() || 'Deal'}`, pence: toPence(d.savings) }))
  const discounts = [
    ...dealSavings,
    ...promotionLines(order, sources, subtotalPence - sum(dealSavings)),
    ...vouchers.map((v) => ({ label: `Voucher: ${v.title} (${formatVoucherCode(v.code)})`, pence: v.pence })),
  ]

  // The saved fee is what was left after a delivery voucher, which has its own line above.
  const feePence = toPence(order.delivery_fee) + sum(vouchers.filter((v) => v.delivery))
  let delivery: OrderReceipt['delivery'] = pickup || order.delivery_fee == null ? null
    : { label: reward?.discount_type === 'free_delivery' ? 'Delivery fee (loyalty reward)' : 'Delivery fee', pence: feePence }

  let otherPence = 0
  const gap = totalPence - (subtotalPence - sum(discounts) + (delivery?.pence ?? 0))
  if (gap > 0) {
    if (!pickup && !delivery) delivery = { label: 'Delivery fee', pence: gap }
    else otherPence = gap
  } else if (gap < 0) {
    // A money-off reward is saved nowhere on the order, so it is whatever is left.
    const unpricedDeal = ticket.packs.some((p) => p.paid === null && !applied.some((d) => d.deal_id === p.dealId && d.paid != null))
    const label = reward ? `Loyalty reward: ${reward.title}`
      : order.points_redeemed ? 'Loyalty reward'
      : unpricedDeal ? 'Deal saving' : 'Discount'
    discounts.push({ label, pence: -gap })
  }

  return { lines, subtotalPence, discounts, delivery, otherPence, totalPence, pickup }
}
