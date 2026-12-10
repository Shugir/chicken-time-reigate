// What a printed refund receipt says. Pure, so every figure on the slip is unit-tested.

import type { RefundType } from './refund-math'
import { vatBreakdown, vatDisplay } from '@/lib/vat'

export const REFUND_TYPE_LABELS: Record<RefundType, string> = {
  full: 'Full',
  items: 'By Items',
  delivery: 'Delivery Fee',
  custom: 'Custom Amount',
}

export interface ReceiptRefundRow {
  id: string
  amount_pence: number
  refund_type: RefundType
  status: 'pending' | 'succeeded' | 'failed'
  refunded_items_json?: { order_item_id: string; quantity: number }[] | null
  reason: string
  note: string | null
  issued_by_email: string | null
  stripe_refund_id: string | null
  created_at: string
}

export interface ReceiptOrderRow {
  id: string
  short_ref?: string | null
  customer_name: string | null
  customer_email: string | null
  customer_phone: string | null
  total_amount: number | string
  order_items?: { id: string; item_name: string }[]
}

export interface ReceiptStore {
  store_address: string | null
  contact_phone: string | null
  show_vat: boolean | null
  vat_rate: number | string | null
  vat_number?: string | null
}

export interface RefundReceiptData {
  storeName: string
  storeAddress: string | null
  storePhone: string | null
  /** VAT inside the refunded amount, and the VAT number; null when VAT display is off. */
  vat: { label: string; vatPence: number; numberLine: string | null } | null
  orderRef: string
  stripeRefundId: string | null
  refundedAt: string
  customerName: string | null
  customerContact: string | null
  typeLabel: string
  items: { name: string; quantity: number }[]
  reason: string
  note: string | null
  originalPence: number
  refundedNowPence: number
  refundedToDatePence: number
  netPence: number
  issuedBy: string
}

export const STORE_NAME = 'Chicken Time Reigate'
const pence = (gbp: number | string) => Math.round(Number(gbp) * 100)
export const shortRef = (order: { id: string; short_ref?: string | null }) =>
  `#${(order.short_ref ?? order.id.slice(-6)).toUpperCase()}`
export const gbp = (p: number) => `£${(p / 100).toFixed(2)}`

/**
 * `siblings` are every refund on the order (this one included). "To date" counts the
 * succeeded ones up to and including this refund, so a reprint of an old slip shows the
 * figures as they stood when it was issued, not today's.
 */
export function buildRefundReceipt(input: {
  refund: ReceiptRefundRow
  order: ReceiptOrderRow
  siblings: Pick<ReceiptRefundRow, 'id' | 'amount_pence' | 'status' | 'created_at'>[]
  store: ReceiptStore | null
}): RefundReceiptData {
  const { refund, order, store } = input
  const at = Date.parse(refund.created_at)
  const counted = input.siblings.filter((r) =>
    r.status === 'succeeded' && (r.id === refund.id || Date.parse(r.created_at) <= at))
  if (!counted.some((r) => r.id === refund.id)) counted.push(refund)
  const toDate = counted.reduce((s, r) => s + r.amount_pence, 0)
  const original = pence(order.total_amount)

  const names = new Map((order.order_items ?? []).map((i) => [i.id, i.item_name]))
  const items = refund.refund_type === 'items'
    ? (refund.refunded_items_json ?? []).map((it) => ({ name: names.get(it.order_item_id) ?? 'Item', quantity: it.quantity }))
    : []

  const vat = vatBreakdown(vatDisplay(store), refund.amount_pence)
  return {
    storeName: STORE_NAME,
    storeAddress: store?.store_address?.trim() || null,
    storePhone: store?.contact_phone?.trim() || null,
    vat: vat && { label: vat.label, vatPence: vat.vatPence, numberLine: vat.numberLine },
    orderRef: shortRef(order),
    stripeRefundId: refund.stripe_refund_id,
    refundedAt: refund.created_at,
    customerName: order.customer_name,
    customerContact: order.customer_phone || order.customer_email || null,
    typeLabel: REFUND_TYPE_LABELS[refund.refund_type] ?? refund.refund_type,
    items,
    reason: refund.reason,
    note: refund.note?.trim() || null,
    originalPence: original,
    refundedNowPence: refund.amount_pence,
    refundedToDatePence: toDate,
    netPence: Math.max(0, original - toDate),
    issuedBy: refund.issued_by_email ?? 'Staff',
  }
}

/** "10 Dec 2026, 14:05" in UK time, whatever the till's own clock zone. */
export function londonDateTime(iso: string): string {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/London', day: 'numeric', month: 'short', year: 'numeric',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).format(new Date(iso))
}
