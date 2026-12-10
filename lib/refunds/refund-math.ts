// Manual refunds: what an order can still give back, and how much a refund request is
// worth. Pure, integer pence, shared by the admin panel (live totals) and the API
// (the authority: the panel's figures are never trusted).

export const REFUND_TYPES = ['full', 'items', 'delivery', 'custom'] as const
export type RefundType = (typeof REFUND_TYPES)[number]

export const REFUND_REASONS = [
  'Missing item', 'Wrong item', 'Late delivery', 'Food quality', 'Order cancelled', 'Goodwill / Other',
] as const

export const NOTE_MAX = 500

/**
 * Never refundable: an abandoned checkout, or a card only authorised and still waiting for
 * the shop. Everything else may have been charged, `cancelled` included (an order cancelled
 * after capture). Whether money was actually captured is Stripe's answer, checked on refund.
 */
export const UNPAID_STATUSES = ['pending', 'pending_approval'] as const
export const isRefundableStatus = (status: string) => !(UNPAID_STATUSES as readonly string[]).includes(status)

export interface RefundOrderItem { id: string; item_name: string | null; quantity: number; unit_price: number | string }
export interface RefundOrder {
  id: string
  status: string
  total_amount: number | string
  delivery_fee?: number | string | null
  order_items: RefundOrderItem[]
}
export interface RefundedItem { order_item_id: string; quantity: number }
export interface PastRefund {
  amount_pence: number
  refund_type: RefundType
  status: 'pending' | 'succeeded' | 'failed'
  refunded_items_json?: RefundedItem[] | null
}

const pence = (gbp: number | string | null | undefined) => Math.round(Number(gbp ?? 0) * 100)
/** Pending refunds hold their money until Stripe answers. */
const counts = (r: PastRefund) => r.status === 'pending' || r.status === 'succeeded'

export interface RefundSummary {
  totalPence: number
  refundedPence: number
  remainingPence: number
  /** Null when the order predates the stored fee (or had none). */
  deliveryFeePence: number | null
  deliveryRefunded: boolean
  /** Quantity already refunded, per order item. */
  itemsRefunded: Record<string, number>
  /**
   * Share of the item prices the customer actually paid after promo/deal discounts
   * (1 = no discount). Item refunds are scaled by it, so refunding a £10 item from a
   * half-price order returns £5, not £10.
   */
  paidRatio: number
}

/**
 * `stripeLeftPence`, when known, is what Stripe itself says is still refundable on the
 * payment. It caps the balance, so money refunded outside this panel (Stripe dashboard,
 * a kitchen reject) is never refunded twice.
 */
export function summarise(order: RefundOrder, refunds: PastRefund[], stripeLeftPence?: number | null): RefundSummary {
  const live = refunds.filter(counts)
  const totalPence = pence(order.total_amount)
  const refundedPence = live.reduce((s, r) => s + r.amount_pence, 0)
  const fee = pence(order.delivery_fee)
  const deliveryFeePence = fee > 0 ? fee : null

  const itemsRefunded: Record<string, number> = {}
  for (const r of live) {
    for (const it of r.refunded_items_json ?? []) itemsRefunded[it.order_item_id] = (itemsRefunded[it.order_item_id] ?? 0) + it.quantity
  }

  const itemsPence = order.order_items.reduce((s, i) => s + pence(i.unit_price) * i.quantity, 0)
  const paidForItems = totalPence - (deliveryFeePence ?? 0)
  const paidRatio = itemsPence > 0 ? Math.min(1, Math.max(0, paidForItems / itemsPence)) : 1

  return {
    totalPence,
    refundedPence,
    remainingPence: Math.max(0, Math.min(totalPence - refundedPence, stripeLeftPence ?? Infinity)),
    deliveryFeePence,
    deliveryRefunded: live.some((r) => r.refund_type === 'delivery' || r.refund_type === 'full'),
    itemsRefunded,
    paidRatio,
  }
}

/** What refunding `quantity` of one line returns, at the price actually paid. */
export const itemRefundPence = (item: RefundOrderItem, quantity: number, paidRatio: number) =>
  Math.round(pence(item.unit_price) * quantity * paidRatio)

export interface RefundRequest {
  type: RefundType
  amount_pence?: number
  items?: RefundedItem[]
}

export type RefundQuote = { ok: true; amountPence: number; items: RefundedItem[] } | { ok: false; error: string }

/** The exact amount a request refunds, or why it cannot. */
export function quoteRefund(order: RefundOrder, refunds: PastRefund[], req: RefundRequest, stripeLeftPence?: number | null): RefundQuote {
  if (!isRefundableStatus(order.status)) return { ok: false, error: 'This order has no captured payment to refund.' }
  const s = summarise(order, refunds, stripeLeftPence)
  if (s.remainingPence <= 0) return { ok: false, error: 'This order has already been fully refunded.' }

  let amountPence: number
  let items: RefundedItem[] = []
  switch (req.type) {
    case 'full':
      amountPence = s.remainingPence
      break
    case 'delivery':
      if (s.deliveryFeePence === null) return { ok: false, error: 'This order has no delivery fee to refund.' }
      if (s.deliveryRefunded) return { ok: false, error: 'The delivery fee has already been refunded.' }
      amountPence = s.deliveryFeePence
      break
    case 'custom':
      if (!Number.isInteger(req.amount_pence)) return { ok: false, error: 'Enter an amount in pounds and pence.' }
      amountPence = req.amount_pence as number
      break
    case 'items': {
      const byId = new Map(order.order_items.map((i) => [i.id, i]))
      const merged = new Map<string, number>()
      for (const it of req.items ?? []) {
        if (!byId.has(it?.order_item_id) || !Number.isInteger(it.quantity) || it.quantity < 1) return { ok: false, error: 'Invalid item selection.' }
        merged.set(it.order_item_id, (merged.get(it.order_item_id) ?? 0) + it.quantity)
      }
      if (merged.size === 0) return { ok: false, error: 'Select at least one item to refund.' }
      amountPence = 0
      for (const [id, qty] of merged) {
        const item = byId.get(id)!
        const left = item.quantity - (s.itemsRefunded[id] ?? 0)
        if (qty > left) return { ok: false, error: `Only ${left} × ${item.item_name ?? 'item'} left to refund.` }
        amountPence += itemRefundPence(item, qty, s.paidRatio)
        items.push({ order_item_id: id, quantity: qty })
      }
      break
    }
    default:
      return { ok: false, error: 'Unknown refund type.' }
  }

  if (amountPence <= 0) return { ok: false, error: 'Refund amount must be more than £0.00.' }
  if (amountPence > s.remainingPence) {
    return { ok: false, error: `That is more than the £${(s.remainingPence / 100).toFixed(2)} left to refund.` }
  }
  if (req.type !== 'items') items = []
  return { ok: true, amountPence, items }
}

/** Net revenue of one order: what was charged less what has been refunded. */
export const netOf = (o: { total_amount: number | string; refunded_amount?: number | string | null }) =>
  Math.max(0, Number(o.total_amount) - Number(o.refunded_amount ?? 0))

/** "Refunded" / "Partially refunded (£2.50)" / null. */
export function refundBadge(o: { refund_status?: string | null; refunded_amount?: number | string | null }): string | null {
  if (o.refund_status === 'full') return 'Refunded'
  if (o.refund_status === 'partial') return `Partially refunded (£${Number(o.refunded_amount ?? 0).toFixed(2)})`
  return null
}

export const orderRef = (id: string) => `#${id.slice(-6).toUpperCase()}`
