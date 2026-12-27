// The accounting engine behind the Reports Hub. Pure: rows in, ReportDocs out.
// Money is integer pence throughout. Days are London calendar days.

import { earlierRefunds, isPaidSale } from '@/lib/admin/pipeline'
import { includedVatPence } from '@/lib/vat'
import { extraQty, type FreeCounts, type SelectedExtra } from '@/lib/order-modifiers'
import { categoryLabel } from './expenses'
import { formatCell, pct, type Column, type ReportDoc, type ReportId, type Section } from './doc'
import { bucketKeys, bucketLabel, bucketOf, londonDayStartIso, londonTime, londonYmd, ukDate, type Bucket, type DateRange } from './periods'

// ---- Input rows (what lib/reports/load.ts selects) --------------------------------

export interface ReportOrderItem {
  quantity: number
  unit_price: number | string | null
  item_name: string | null
  menu_item_id: string | null
  deal_id: string | null
  deal_instance: number | null
  deal_unit_price: number | string | null
  extras?: SelectedExtra[] | null
}
export interface ReportVoucher {
  state: string
  discount_pence: number
  vouchers: {
    voucher_campaigns: { name: string; offer_type: string } | null
    voucher_batches: { issuance_mode: string; voucher_booklets: { title: string } | null } | null
  } | null
}
export interface ReportOrder {
  id: string
  short_ref: string | null
  created_at: string
  updated_at: string | null
  accepted_at: string | null
  status: string
  order_type: string | null
  total_amount: number | string
  delivery_fee: number | string | null
  stripe_payment_intent_id: string | null
  stripe_fee_pence: number | null
  refunded_amount?: number | string | null
  driver_id: string | null
  refused_by_driver_id: string | null
  delivery_status: string | null
  /** `boxes` and `paid` (pounds, for all the boxes) are missing on orders placed before they were recorded. */
  applied_deals: { deal_id?: string; name?: string; savings?: number; boxes?: number; paid?: number }[] | null
  order_items?: ReportOrderItem[] | null
  /** Promo code, flash deal and food vouchers together. Deals, rewards and delivery vouchers are not in it. */
  discount_applied?: number | string | null
  points_redeemed?: number | null
  voucher_redemptions?: ReportVoucher[] | null
}
export interface ReportLoyalty {
  transactions: { points: number; type: string; order_id: string | null }[]
  /** What customers hold now, whatever the period. */
  outstandingPoints: number
  accounts: number
  /** Points charged per £1 of a money-off reward; null when the rate could not be read. */
  pointsPerPound: number | null
}
export interface ReportRefund {
  id: string
  created_at: string
  amount_pence: number
  refund_type: string
  reason: string
  issued_by_email: string | null
  stripe_refund_id: string | null
  orders: { short_ref: string | null; customer_name: string | null; created_at?: string | null } | null
}
export interface ReportExpense {
  expense_date: string
  category: string
  amount_pence: number
  vat_pence: number
}
export interface ReportInput {
  range: DateRange
  bucket: Bucket
  /** VAT rate when the shop shows VAT (is VAT registered), else null. */
  vatRate: number | null
  orders: ReportOrder[]
  refunds: ReportRefund[]
  expenses: ReportExpense[]
  driverNames: Record<string, string>
  dealNames: Record<string, string>
  itemCategories: Record<string, string>
  /** By lower-case item name: checkout does not save which menu item a line was. */
  menuByName?: Record<string, { category: string | null; free: FreeCounts | null }>
  loyalty?: ReportLoyalty
}

// ---- Per-order money ----------------------------------------------------------------

export const toPence = (v: number | string | null | undefined) => {
  const n = Math.round(Number(v ?? 0) * 100)
  return Number.isFinite(n) ? n : 0
}

/**
 * What one order is worth. `total` is what the customer was charged. Food before
 * discounts is the item lines; every discount source (deal, promo, reward) is the gap
 * between that and what was charged for food, so nothing depends on which one applied.
 */
export function orderMoney(o: ReportOrder) {
  const total = toPence(o.total_amount)
  const delivery = Math.min(toPence(o.delivery_fee), total)
  const foodCharged = total - delivery
  const lines = (o.order_items ?? []).reduce((s, i) => s + toPence(i.unit_price) * (i.quantity || 0), 0)
  const grossFood = Math.max(lines, foodCharged)
  return { total, delivery, grossFood, discount: grossFood - foodCharged }
}

/** The vouchers used on an order. A released one was freed because the order was never paid for. */
const vouchersOn = (o: ReportOrder) => (o.voucher_redemptions ?? []).filter((v) => v.state !== 'released')
const isDeliveryVoucher = (v: ReportVoucher) => v.vouchers?.voucher_campaigns?.offer_type === 'free_delivery'
const sumPence = (vs: ReportVoucher[]) => vs.reduce((s, v) => s + v.discount_pence, 0)

/** Where an order's discounts came from, in pence. `vouchers` includes `deliveryVouchers`. */
export interface DiscountSplit { deals: number; vouchers: number; deliveryVouchers: number; promos: number; rewards: number; other: number }
const noDiscounts = (): DiscountSplit => ({ deals: 0, vouchers: 0, deliveryVouchers: 0, promos: 0, rewards: 0, other: 0 })

/**
 * Splits `orderMoney().discount`, plus any delivery voucher, by source. The parts always add up
 * to the whole: no source gets more than is left, and what the order does not explain is a
 * reward when points were spent on it, else `other`.
 */
export function discountSplit(o: ReportOrder): DiscountSplit {
  const used = vouchersOn(o)
  const deliveryVouchers = sumPence(used.filter(isDeliveryVoucher))
  const foodVouchers = sumPence(used) - deliveryVouchers
  let left = orderMoney(o).discount
  const take = (pence: number) => { const n = Math.min(left, Math.max(0, pence)); left -= n; return n }
  const vouchers = take(foodVouchers)
  const promos = take(toPence(o.discount_applied) - foodVouchers)
  const deals = take(orderDeals(o).reduce((s, d) => s + d.gross - d.net, 0))
  const reward = (o.points_redeemed ?? 0) > 0
  return { deals, vouchers: vouchers + deliveryVouchers, deliveryVouchers, promos, rewards: reward ? left : 0, other: reward ? 0 : left }
}

const isSale = (o: ReportOrder) => isPaidSale(o)
const isCollection = (o: ReportOrder) => o.order_type === 'pickup'
const vatOf = (pence: number, rate: number | null) => (rate ? includedVatPence(pence, rate) : 0)

// ---- Sales totals (shared by Sales, P&L, Day End) ------------------------------------

export interface SalesTotals {
  orders: number
  collection: number
  delivery: number
  grossSales: number
  discounts: number
  /** `discounts` by source. */
  discountsBy: DiscountSplit
  deliveryFees: number
  takings: number
  refunds: number
  refundCount: number
  netSales: number
  outputVat: number
  refundVat: number
  netVat: number
  exVatNet: number
}

const zeroSales = (): SalesTotals => ({
  orders: 0, collection: 0, delivery: 0, grossSales: 0, discounts: 0, discountsBy: noDiscounts(), deliveryFees: 0, takings: 0,
  refunds: 0, refundCount: 0, netSales: 0, outputVat: 0, refundVat: 0, netVat: 0, exVatNet: 0,
})

function addOrder(t: SalesTotals, o: ReportOrder, rate: number | null) {
  const m = orderMoney(o)
  t.orders += 1
  if (isCollection(o)) t.collection += 1
  else t.delivery += 1
  // The saved fee is what was left after a delivery voucher.
  const by = discountSplit(o)
  t.grossSales += m.grossFood + m.delivery + by.deliveryVouchers
  t.discounts += m.discount + by.deliveryVouchers
  for (const k of Object.keys(by) as (keyof DiscountSplit)[]) t.discountsBy[k] += by[k]
  t.deliveryFees += m.delivery
  t.takings += m.total
  // VAT per transaction, so period totals always equal the sum of their rows.
  t.outputVat += vatOf(m.total, rate)
}

function addRefund(t: SalesTotals, r: ReportRefund, rate: number | null) {
  t.refunds += r.amount_pence
  t.refundCount += 1
  t.refundVat += vatOf(r.amount_pence, rate)
}

function finish(t: SalesTotals): SalesTotals {
  t.netSales = t.takings - t.refunds
  t.netVat = t.outputVat - t.refundVat
  t.exVatNet = t.netSales - t.netVat
  return t
}

export function salesTotals(input: Pick<ReportInput, 'orders' | 'refunds' | 'vatRate'>): SalesTotals {
  const t = zeroSales()
  for (const o of input.orders) if (isSale(o)) addOrder(t, o, input.vatRate)
  for (const r of input.refunds) addRefund(t, r, input.vatRate)
  return finish(t)
}

export function salesByBucket(input: ReportInput): { key: string; label: string; totals: SalesTotals }[] {
  const map = new Map(bucketKeys(input.range, input.bucket).map((k) => [k, zeroSales()]))
  const at = (iso: string) => map.get(bucketOf(londonYmd(iso), input.bucket))
  for (const o of input.orders) if (isSale(o)) { const t = at(o.created_at); if (t) addOrder(t, o, input.vatRate) }
  for (const r of input.refunds) { const t = at(r.created_at); if (t) addRefund(t, r, input.vatRate) }
  return [...map].map(([key, totals]) => ({ key, label: bucketLabel(key, input.bucket), totals: finish(totals) }))
}

// ---- Profit & loss ------------------------------------------------------------------

export interface ProfitAndLoss {
  sales: SalesTotals
  netRevenue: number
  netRevenueExVat: number
  stripeFees: number
  missingFees: number
  expensesByCategory: { category: string; gross: number; inputVat: number; cost: number }[]
  expensesTotal: number
  inputVat: number
  profit: number
  marginPct: number
  vatPayable: number
}

export function profitAndLoss(input: ReportInput): ProfitAndLoss {
  const sales = salesTotals(input)
  const registered = input.vatRate !== null
  const paid = input.orders.filter((o) => isSale(o) && o.stripe_payment_intent_id)
  const stripeFees = paid.reduce((s, o) => s + (o.stripe_fee_pence ?? 0), 0)
  const missingFees = paid.filter((o) => o.stripe_fee_pence === null).length

  const cats = new Map<string, { gross: number; inputVat: number }>()
  for (const e of input.expenses) {
    const c = cats.get(e.category) ?? { gross: 0, inputVat: 0 }
    c.gross += e.amount_pence
    c.inputVat += e.vat_pence
    cats.set(e.category, c)
  }
  // VAT registered: reclaimable input VAT is not a cost. Otherwise the whole invoice is.
  const expensesByCategory = [...cats].map(([category, c]) => ({ category, ...c, cost: registered ? c.gross - c.inputVat : c.gross }))
    .sort((a, b) => b.cost - a.cost)
  const expensesTotal = expensesByCategory.reduce((s, c) => s + c.cost, 0)
  const inputVat = registered ? expensesByCategory.reduce((s, c) => s + c.inputVat, 0) : 0

  const netRevenue = sales.netSales
  const netRevenueExVat = registered ? sales.exVatNet : netRevenue
  const profit = netRevenueExVat - stripeFees - expensesTotal
  return {
    sales, netRevenue, netRevenueExVat, stripeFees, missingFees, expensesByCategory, expensesTotal, inputVat,
    profit, marginPct: pct(profit, netRevenueExVat), vatPayable: sales.netVat - inputVat,
  }
}

// ---- Report documents -----------------------------------------------------------------

const col = (key: string, label: string, kind: Column['kind'] = 'money'): Column => ({ key, label, kind })

/** Refunds counted here for orders placed before the period, which can push a day's net below zero. */
export function earlierRefundNote(input: Pick<ReportInput, 'refunds' | 'range'>): string[] {
  const amount = earlierRefunds(input.refunds, londonDayStartIso(input.range.from))
  if (!amount) return []
  const when = input.range.from === input.range.to ? `on ${ukDate(input.range.from)} for orders from earlier dates` : `in this period for orders placed before ${ukDate(input.range.from)}`
  return [`Includes ${formatCell(amount, 'money')} refunded ${when}.`]
}
const feeNote = (n: number) => `${n} paid order${n === 1 ? ' has' : 's have'} no Stripe fee synced yet; fee totals exclude them. Use "Sync missing Stripe fees".`

export const STRIPE_DASHBOARD_NOTE = 'Refunds made directly in the Stripe dashboard are not recorded here and are not taken off these figures. Issue refunds from the Refunds page.'

const discountRows = (by: DiscountSplit) => [
  { source: 'Deals', amount: by.deals },
  { source: 'Vouchers', amount: by.vouchers },
  { source: 'Promo codes & flash deals', amount: by.promos },
  { source: 'Loyalty rewards', amount: by.rewards },
  { source: 'Other (source not recorded)', amount: by.other },
]

export function discountSection(t: SalesTotals): Section {
  return {
    id: 'discounts', title: 'Discounts by source', columns: [col('source', 'Source', 'text'), col('amount', 'Discount given')],
    rows: discountRows(t.discountsBy), total: { source: 'Total', amount: t.discounts }, thermal: ['source', 'amount'],
  }
}

export function salesSection(rows: { label: string; totals: SalesTotals }[], vat: boolean, total: SalesTotals, title = 'Period breakdown'): Section {
  const cols = [
    col('period', 'Period', 'text'), col('orders', 'Orders', 'int'), col('collection', 'Collection', 'int'), col('delivery', 'Delivery', 'int'),
    col('gross', 'Menu value'), col('discounts', 'Discounts'), col('fees', 'Delivery fees'), col('refunds', 'Refunds'), col('net', 'Net sales (inc. VAT)'),
    ...(vat ? [col('exvat', 'Net revenue (ex-VAT)'), col('outvat', 'Output VAT'), col('refvat', 'VAT on refunds'), col('vatdue', 'Net VAT due')] : []),
  ]
  const row = (label: string, t: SalesTotals) => ({
    period: label, orders: t.orders, collection: t.collection, delivery: t.delivery, gross: t.grossSales, discounts: t.discounts,
    fees: t.deliveryFees, refunds: t.refunds, net: t.netSales, exvat: t.exVatNet, outvat: t.outputVat, refvat: t.refundVat, vatdue: t.netVat,
  })
  return { id: 'breakdown', title, columns: cols, rows: rows.map((r) => row(r.label, r.totals)), total: row('Total', total), thermal: ['period', 'net'] }
}

function salesKpis(t: SalesTotals, vat: boolean): ReportDoc['kpis'] {
  return [
    { label: 'Orders', value: t.orders, kind: 'int' },
    { label: 'Collection', value: t.collection, kind: 'int' },
    { label: 'Delivery', value: t.delivery, kind: 'int' },
    { label: 'Menu value (before discounts)', value: t.grossSales, kind: 'money' },
    { label: 'Discounts & deals', value: -t.discounts, kind: 'money' },
    { label: 'Gross sales (inc. VAT)', value: t.takings, kind: 'money' },
    { label: 'Delivery fees (incl.)', value: t.deliveryFees, kind: 'money' },
    { label: `Refunds processed (${t.refundCount})`, value: -t.refunds, kind: 'money' },
    { label: 'Net sales (inc. VAT)', value: t.netSales, kind: 'money', strong: true },
    ...(vat ? [
      { label: 'Net revenue (ex-VAT)', value: t.exVatNet, kind: 'money' as const },
      { label: 'Output VAT collected', value: t.outputVat, kind: 'money' as const },
      { label: 'VAT on refunds', value: -t.refundVat, kind: 'money' as const },
      { label: 'Net output VAT due', value: t.netVat, kind: 'money' as const, strong: true },
    ] : []),
  ]
}

const menuItemOf = (input: ReportInput, i: ReportOrderItem) => input.menuByName?.[i.item_name?.trim().toLowerCase() ?? '']

export function itemSections(input: ReportInput): Section[] {
  const items = new Map<string, { qty: number; value: number }>()
  const cats = new Map<string, { qty: number; value: number }>()
  const all = { qty: 0, value: 0 }
  for (const o of input.orders) {
    if (!isSale(o)) continue
    for (const i of o.order_items ?? []) {
      const value = toPence(i.unit_price) * (i.quantity || 0)
      const name = i.item_name?.trim() || 'Unnamed item'
      const cat = (i.menu_item_id && input.itemCategories[i.menu_item_id]) || menuItemOf(input, i)?.category || 'Uncategorised'
      all.qty += i.quantity || 0
      all.value += value
      for (const [map, key] of [[items, name], [cats, cat]] as const) {
        const e = map.get(key) ?? { qty: 0, value: 0 }
        e.qty += i.quantity || 0
        e.value += value
        map.set(key, e)
      }
    }
  }
  const top = [...items].sort((a, b) => b[1].qty - a[1].qty || b[1].value - a[1].value).slice(0, 20)
  const byCat = [...cats].sort((a, b) => b[1].value - a[1].value)
  return [
    {
      id: 'top-items', title: 'Top-selling items (top 20)', columns: [col('item', 'Item', 'text'), col('qty', 'Qty sold', 'int'), col('value', 'Line value (before discounts)')],
      rows: top.map(([item, e]) => ({ item, qty: e.qty, value: e.value })), thermal: ['item', 'qty'], empty: 'No items sold in this period.',
    },
    {
      id: 'categories', title: 'Sales by category', columns: [col('category', 'Category', 'text'), col('qty', 'Qty sold', 'int'), col('value', 'Line value (before discounts)')],
      rows: byCat.map(([category, e]) => ({ category, qty: e.qty, value: e.value })), total: { category: 'Total', ...all }, empty: 'No items sold in this period.',
    },
  ]
}

export function salesReport(input: ReportInput): ReportDoc {
  const vat = input.vatRate !== null
  const total = salesTotals(input)
  return {
    id: 'sales', title: 'Sales & HMRC VAT Report',
    kpis: salesKpis(total, vat),
    sections: [salesSection(salesByBucket(input), vat, total), discountSection(total), ...itemSections(input)],
    notes: [
      ...earlierRefundNote(input),
      'Sales count orders where money was taken (not abandoned checkouts, card holds awaiting acceptance, or rejected orders whose card hold was released). An order cancelled after it was charged counts, and its refund is taken off. Refunds are counted on the day they were issued.',
      STRIPE_DASHBOARD_NOTE,
      'A free-delivery loyalty reward is not in the discounts: the fee it waived is not recorded.',
      vat ? `Prices are VAT-inclusive; VAT shown is the ${input.vatRate}% portion already inside each charge and refund.` : 'VAT display is off in Store Settings, so no VAT is shown.',
    ],
  }
}

export function pnlStatement(p: ProfitAndLoss, vat: boolean, vatRate: number | null = null): Section {
  const rows: Record<string, string | number>[] = [
    { line: 'Menu value (before discounts, incl. delivery fees)', amount: p.sales.grossSales },
    ...discountRows(p.sales.discountsBy).filter((d) => d.amount !== 0).map((d) => ({ line: `Less: ${d.source}`, amount: -d.amount })),
    { line: 'Gross sales (inc. VAT)', amount: p.sales.takings },
    { line: 'Less: Refunds', amount: -p.sales.refunds },
    { line: 'Net sales (inc. VAT)', amount: p.netRevenue },
    ...(vat ? [{ line: `Less: Output VAT (${vatRate}%, net of refunds)`, amount: -p.sales.netVat }, { line: 'Net revenue (ex-VAT)', amount: p.netRevenueExVat }] : []),
    { line: 'Less: Stripe processing fees', amount: -p.stripeFees },
    ...p.expensesByCategory.map((c) => ({ line: `Less: ${categoryLabel(c.category)}`, amount: -c.cost })),
    { line: 'Total expenses', amount: -p.expensesTotal },
  ]
  return {
    id: 'statement', title: 'Profit & loss statement', columns: [col('line', 'Line', 'text'), col('amount', 'Amount')],
    rows, total: { line: `Net operating profit (${p.marginPct.toFixed(1)}% margin)`, amount: p.profit }, thermal: ['line', 'amount'],
  }
}

export function vatBox(p: ProfitAndLoss): Section {
  return {
    id: 'vat', title: 'HMRC VAT summary', columns: [col('line', 'Line', 'text'), col('amount', 'Amount')],
    rows: [
      { line: 'Output VAT on sales', amount: p.sales.outputVat },
      { line: 'Less VAT on refunds', amount: -p.sales.refundVat },
      { line: 'Less reclaimable input VAT', amount: -p.inputVat },
    ],
    total: { line: p.vatPayable >= 0 ? 'Net VAT payable to HMRC' : 'Net VAT refundable from HMRC', amount: Math.abs(p.vatPayable) },
    thermal: ['line', 'amount'],
  }
}

export function pnlReport(input: ReportInput): ReportDoc {
  const vat = input.vatRate !== null
  const p = profitAndLoss(input)
  return {
    id: 'pnl', title: 'Profit & Loss',
    kpis: [
      { label: 'Gross sales (inc. VAT)', value: p.sales.takings, kind: 'money' },
      { label: 'Refunds processed', value: -p.sales.refunds, kind: 'money' },
      { label: 'Net sales (inc. VAT)', value: p.netRevenue, kind: 'money' },
      ...(vat ? [{ label: 'Net revenue (ex-VAT)', value: p.netRevenueExVat, kind: 'money' as const }] : []),
      { label: 'Stripe fees', value: -p.stripeFees, kind: 'money' },
      { label: 'Expenses', value: -p.expensesTotal, kind: 'money' },
      { label: 'Net operating profit', value: p.profit, kind: 'money', strong: true },
      { label: 'Profit margin', value: p.marginPct, kind: 'pct' },
      ...(vat ? [{ label: p.vatPayable >= 0 ? 'VAT payable' : 'VAT refundable', value: Math.abs(p.vatPayable), kind: 'money' as const }] : []),
    ],
    sections: [pnlStatement(p, vat, input.vatRate), ...(vat ? [vatBox(p)] : [])],
    notes: [
      ...earlierRefundNote(input),
      ...(p.missingFees ? [feeNote(p.missingFees)] : []),
      vat ? 'Expenses are shown net of reclaimable input VAT.' : 'Not VAT registered (VAT display off): expenses are shown at the full amount paid.',
    ],
    missingFees: p.missingFees,
  }
}

export function refundsReport(input: ReportInput): ReportDoc {
  const sales = salesTotals(input)
  const byType = new Map<string, { count: number; amount: number }>()
  const byReason = new Map<string, { count: number; amount: number }>()
  for (const r of input.refunds) {
    for (const [map, key] of [[byType, r.refund_type], [byReason, r.reason || 'No reason']] as const) {
      const e = map.get(key) ?? { count: 0, amount: 0 }
      e.count += 1
      e.amount += r.amount_pence
      map.set(key, e)
    }
  }
  const typeLabel: Record<string, string> = { full: 'Full', custom: 'Partial (custom amount)', items: 'Items', delivery: 'Delivery fee' }
  const n = (t: string) => byType.get(t)?.count ?? 0
  return {
    id: 'refunds', title: 'Refunds Report',
    kpis: [
      { label: 'Total refunded', value: sales.refunds, kind: 'money', strong: true },
      { label: 'Refunds issued', value: sales.refundCount, kind: 'int' },
      { label: 'Full', value: n('full'), kind: 'int' },
      { label: 'Partial (custom)', value: n('custom'), kind: 'int' },
      { label: 'Item refunds', value: n('items'), kind: 'int' },
      { label: 'Delivery-fee refunds', value: n('delivery'), kind: 'int' },
      { label: 'Refunds as % of gross sales (inc. VAT)', value: pct(sales.refunds, sales.takings), kind: 'pct' },
    ],
    sections: [
      {
        id: 'types', title: 'By type', columns: [col('type', 'Type', 'text'), col('count', 'Count', 'int'), col('amount', 'Amount')],
        rows: [...byType].map(([t, e]) => ({ type: typeLabel[t] ?? t, count: e.count, amount: e.amount })), thermal: ['type', 'amount'], empty: 'No refunds.',
      },
      {
        id: 'reasons', title: 'By reason', columns: [col('reason', 'Reason', 'text'), col('count', 'Count', 'int'), col('amount', 'Amount')],
        rows: [...byReason].sort((a, b) => b[1].amount - a[1].amount).map(([reason, e]) => ({ reason, count: e.count, amount: e.amount })),
        thermal: ['reason', 'amount'], empty: 'No refunds.',
      },
      {
        id: 'audit', title: 'Refund audit trail',
        columns: [col('when', 'Date/time (UK)', 'text'), col('ref', 'Order', 'text'), col('stripe', 'Stripe refund', 'text'), col('customer', 'Customer', 'text'),
          col('type', 'Type', 'text'), col('reason', 'Reason', 'text'), col('by', 'Issued by', 'text'), col('amount', 'Amount')],
        rows: [...input.refunds].sort((a, b) => a.created_at.localeCompare(b.created_at)).map((r) => ({
          when: `${ukDate(londonYmd(r.created_at))} ${londonTime(r.created_at)}`, ref: r.orders?.short_ref ? `#${r.orders.short_ref}` : '',
          stripe: r.stripe_refund_id ?? '', customer: r.orders?.customer_name ?? '', type: typeLabel[r.refund_type] ?? r.refund_type,
          reason: r.reason, by: r.issued_by_email ?? '', amount: r.amount_pence,
        })),
        total: { when: 'Total', amount: sales.refunds }, empty: 'No refunds in this period.',
      },
    ],
    notes: ['Only refunds Stripe confirmed (succeeded) are included, dated when they were issued.', STRIPE_DASHBOARD_NOTE],
  }
}

export function stripeReport(input: ReportInput): ReportDoc {
  const paid = input.orders.filter((o) => isSale(o) && o.stripe_payment_intent_id)
  type T = { charges: number; gross: number; fees: number; syncedGross: number; refunded: number }
  const zero = (): T => ({ charges: 0, gross: 0, fees: 0, syncedGross: 0, refunded: 0 })
  const map = new Map(bucketKeys(input.range, input.bucket).map((k) => [k, zero()]))
  const total = zero()
  const at = (iso: string) => map.get(bucketOf(londonYmd(iso), input.bucket))
  for (const o of paid) {
    const gross = toPence(o.total_amount)
    for (const t of [at(o.created_at), total]) {
      if (!t) continue
      t.charges += 1
      t.gross += gross
      if (o.stripe_fee_pence !== null) { t.fees += o.stripe_fee_pence; t.syncedGross += gross }
    }
  }
  for (const r of input.refunds) for (const t of [at(r.created_at), total]) if (t) t.refunded += r.amount_pence
  const missing = paid.filter((o) => o.stripe_fee_pence === null).length
  const offCard = input.orders.filter((o) => isSale(o) && !o.stripe_payment_intent_id)
  const row = (period: string, t: T) => ({
    period, charges: t.charges, gross: t.gross, fees: t.fees, rate: pct(t.fees, t.syncedGross), refunded: t.refunded, net: t.gross - t.fees - t.refunded,
  })
  return {
    id: 'stripe', title: 'Payment Gateway & Stripe Charges',
    kpis: [
      { label: 'Successful charges', value: total.charges, kind: 'int' },
      { label: 'Gross charged', value: total.gross, kind: 'money' },
      { label: 'Stripe fees', value: -total.fees, kind: 'money' },
      { label: 'Effective fee rate', value: pct(total.fees, total.syncedGross), kind: 'pct' },
      { label: 'Refunded', value: -total.refunded, kind: 'money' },
      { label: 'Net Stripe settlement', value: total.gross - total.fees - total.refunded, kind: 'money', strong: true },
    ],
    sections: [
      {
        id: 'periods', title: 'By period',
        columns: [col('period', 'Period', 'text'), col('charges', 'Charges', 'int'), col('gross', 'Gross charged'), col('fees', 'Stripe fees'),
          col('rate', 'Effective fee', 'pct'), col('refunded', 'Refunded'), col('net', 'Net settlement')],
        rows: [...map].map(([k, t]) => row(bucketLabel(k, input.bucket), t)), total: row('Total', total), thermal: ['period', 'net'],
      },
      {
        id: 'orders', title: 'Order-level reconciliation',
        columns: [col('when', 'Date (UK)', 'text'), col('ref', 'Order', 'text'), col('gross', 'Gross charged'), col('fee', 'Stripe fee'), col('net', 'Net from Stripe'), col('status', 'Fee', 'text')],
        rows: [...paid].sort((a, b) => a.created_at.localeCompare(b.created_at)).map((o) => {
          const gross = toPence(o.total_amount)
          return {
            when: `${ukDate(londonYmd(o.created_at))} ${londonTime(o.created_at)}`, ref: o.short_ref ? `#${o.short_ref}` : o.id.slice(-6).toUpperCase(),
            gross, fee: o.stripe_fee_pence, net: o.stripe_fee_pence === null ? null : gross - o.stripe_fee_pence, status: o.stripe_fee_pence === null ? 'Not synced' : 'Actual',
          }
        }),
        empty: 'No card payments in this period.',
      },
    ],
    notes: [
      'Fees are the actual amounts Stripe charged (from each charge\'s balance transaction), never estimated. The effective rate uses synced orders only.',
      ...(missing ? [feeNote(missing)] : []),
      ...(offCard.length ? [`${offCard.length} paid order${offCard.length === 1 ? '' : 's'} (${formatCell(offCard.reduce((s, o) => s + toPence(o.total_amount), 0), 'money')}) ${offCard.length === 1 ? 'has' : 'have'} no Stripe payment on record. Sales figures include ${offCard.length === 1 ? 'it' : 'them'}; this report does not.`] : []),
      STRIPE_DASHBOARD_NOTE,
    ],
    missingFees: missing,
  }
}

/** Each deal on one order: boxes sold, their contents at menu price, and what they sold for. */
function orderDeals(o: ReportOrder): { id: string; name?: string; boxes: number; gross: number; net: number }[] {
  const byDeal = new Map<string, { boxes: Map<number, number | null>; gross: number }>()
  for (const i of o.order_items ?? []) {
    if (!i.deal_id) continue
    const e = byDeal.get(i.deal_id) ?? { boxes: new Map<number, number | null>(), gross: 0 }
    const box = i.deal_instance ?? 1
    // The price is on the first row of each box only.
    e.boxes.set(box, e.boxes.get(box) ?? (toPence(i.deal_unit_price) || null))
    e.gross += toPence(i.unit_price) * (i.quantity || 0)
    byDeal.set(i.deal_id, e)
  }
  // Deals matched from loose items are only in applied_deals: no item row names them.
  for (const a of o.applied_deals ?? []) if (a.deal_id && !byDeal.has(a.deal_id)) byDeal.set(a.deal_id, { boxes: new Map(), gross: 0 })
  return [...byDeal].map(([id, e]) => {
    const lines = (o.applied_deals ?? []).filter((a) => a.deal_id === id)
    const saved = lines.reduce((s, a) => s + toPence(a.savings), 0)
    let boxes: number
    let net: number
    if (lines.length > 0 && lines.every((a) => a.boxes && a.paid != null)) {
      boxes = lines.reduce((s, a) => s + a.boxes!, 0)
      net = lines.reduce((s, a) => s + toPence(a.paid), 0)
      if (e.boxes.size === 0) e.gross = net + saved
    } else if (e.boxes.size === 0) {
      // An older order: only the saving was recorded, so its revenue is unknown.
      boxes = lines.length
      net = 0
      e.gross = saved
    } else {
      const prices = [...e.boxes.values()]
      const known = prices.find((p) => p !== null)
      boxes = prices.length
      net = known == null ? Math.max(0, e.gross - saved) : prices.reduce<number>((s, p) => s + (p ?? known), 0)
    }
    return { id, name: lines[0]?.name, boxes, gross: Math.max(e.gross, net), net }
  })
}

/** Per deal: boxes sold, value of their contents at menu price, what they sold for. */
export function dealStats(input: ReportInput) {
  const sales = input.orders.filter(isSale)
  type D = { name: string; redemptions: number; gross: number; net: number; orders: Set<string>; orderValue: number }
  const deals = new Map<string, D>()
  const trend = new Map(bucketKeys(input.range, input.bucket).map((k) => [k, { redemptions: 0, discount: 0, net: 0 }]))
  for (const o of sales) {
    const t = trend.get(bucketOf(londonYmd(o.created_at), input.bucket))
    for (const { id, name, boxes, gross, net } of orderDeals(o)) {
      const d = deals.get(id) ?? { name: input.dealNames[id] ?? name ?? 'Unknown deal', redemptions: 0, gross: 0, net: 0, orders: new Set(), orderValue: 0 }
      d.redemptions += boxes
      d.gross += gross
      d.net += net
      if (!d.orders.has(o.id)) { d.orders.add(o.id); d.orderValue += toPence(o.total_amount) }
      deals.set(id, d)
      if (t) { t.redemptions += boxes; t.discount += gross - net; t.net += net }
    }
  }
  return { totalOrders: sales.length, deals: [...deals.values()].sort((a, b) => b.redemptions - a.redemptions), trend }
}

/** The chosen extras the customer paid for: the dearest N in a "first N free" group cost nothing. */
export function paidExtras(extras: SelectedExtra[] | null | undefined, free: FreeCounts | null | undefined): { name: string; pence: number; qty: number }[] {
  const left: Record<string, number> = { ...free }
  return [...(extras ?? [])].sort((a, b) => Number(b.price) - Number(a.price)).flatMap((e) => {
    const waived = Math.min(extraQty(e), (e.category && left[e.category]) || 0)
    if (waived) left[e.category!] -= waived
    const line = { name: e.name, pence: toPence(e.price), qty: extraQty(e) - waived }
    return line.pence > 0 && line.qty > 0 ? [line] : []
  })
}

/** Paid extras and upgrades. Already inside item, deal and sales totals, so never added to them. */
export function upgradeStats(input: ReportInput) {
  const byName = new Map<string, { qty: number; value: number }>()
  let total = 0
  let inDeals = 0
  for (const o of input.orders) {
    if (!isSale(o)) continue
    for (const i of o.order_items ?? []) for (const x of paidExtras(i.extras, menuItemOf(input, i)?.free)) {
      const qty = x.qty * (i.quantity || 0)
      const e = byName.get(x.name) ?? { qty: 0, value: 0 }
      e.qty += qty
      e.value += qty * x.pence
      byName.set(x.name, e)
      total += qty * x.pence
      if (i.deal_id) inDeals += qty * x.pence
    }
  }
  return { total, inDeals, rows: [...byName].map(([name, e]) => ({ name, ...e })).sort((a, b) => b.value - a.value) }
}

export function upgradeSection(input: ReportInput): Section {
  const u = upgradeStats(input)
  return {
    id: 'upgrades', title: 'Paid extras & upgrades (already in sales)', columns: [col('name', 'Extra', 'text'), col('qty', 'Qty sold', 'int'), col('value', 'Revenue')],
    rows: u.rows, total: { name: 'Total', qty: u.rows.reduce((s, r) => s + r.qty, 0), value: u.total }, thermal: ['name', 'value'], empty: 'No paid extras in this period.',
  }
}

export function dealsReport(input: ReportInput): ReportDoc {
  const s = dealStats(input)
  const tot = s.deals.reduce((a, d) => ({ r: a.r + d.redemptions, g: a.g + d.gross, n: a.n + d.net }), { r: 0, g: 0, n: 0 })
  const upgrades = upgradeStats(input)
  const withDeal = new Set(s.deals.flatMap((d) => [...d.orders])).size
  return {
    id: 'deals', title: 'Offers & Deals Report',
    kpis: [
      { label: 'Deal redemptions', value: tot.r, kind: 'int' },
      { label: 'Orders with a deal', value: withDeal, kind: 'int' },
      { label: '% of orders with a deal', value: pct(withDeal, s.totalOrders), kind: 'pct' },
      { label: 'Value before discount', value: tot.g, kind: 'money' },
      { label: 'Discount given', value: -(tot.g - tot.n), kind: 'money' },
      { label: 'Net deal revenue', value: tot.n, kind: 'money', strong: true },
      { label: 'Paid upgrades, all orders', value: upgrades.total, kind: 'money' },
      { label: 'Of which inside deals', value: upgrades.inDeals, kind: 'money' },
    ],
    sections: [
      {
        id: 'deals', title: 'Per-deal performance',
        columns: [col('name', 'Deal', 'text'), col('redemptions', 'Redemptions', 'int'), col('gross', 'Value before discount'), col('discount', 'Discount given'),
          col('net', 'Net revenue'), col('aov', 'Avg order with deal'), col('share', '% of orders', 'pct')],
        rows: s.deals.map((d) => ({
          name: d.name, redemptions: d.redemptions, gross: d.gross, discount: d.gross - d.net, net: d.net,
          aov: d.orders.size ? Math.round(d.orderValue / d.orders.size) : 0, share: pct(d.orders.size, s.totalOrders),
        })),
        total: { name: 'Total', redemptions: tot.r, gross: tot.g, discount: tot.g - tot.n, net: tot.n },
        thermal: ['name', 'redemptions'], empty: 'No deals redeemed in this period.',
      },
      {
        id: 'trend', title: 'Trend by period',
        columns: [col('period', 'Period', 'text'), col('redemptions', 'Redemptions', 'int'), col('discount', 'Discount given'), col('net', 'Net revenue')],
        rows: [...s.trend].map(([k, t]) => ({ period: bucketLabel(k, input.bucket), ...t })),
      },
      upgradeSection(input),
    ],
    notes: [
      'Value before discount is the deal contents at their menu prices; net revenue is what the deal boxes sold for, before any voucher, promo code, reward or refund.',
      'Paid upgrades are already inside net deal revenue and sales, so do not add them on. Free extras are left out using today\'s "first N free" settings.',
      'Price booster uplift is part of the item prices charged and is not recorded separately.',
    ],
  }
}

const ISSUED: Record<string, string> = {
  signup_auto: 'Sign-up offer', single_customer: 'Sent to customers', bulk_segment: 'Sent to a customer group', anonymous_print: 'Printed codes',
}

export function voucherReport(input: ReportInput): ReportDoc {
  type V = { redeemed: number; discount: number; net: number }
  const campaigns = new Map<string, V>()
  const sources = new Map<string, V>()
  const all: V = { redeemed: 0, discount: 0, net: 0 }
  const withV = { orders: 0, net: 0 }
  const without = { orders: 0, net: 0 }
  let returned = 0
  for (const o of input.orders) {
    if (!isSale(o)) continue
    const used = vouchersOn(o)
    const net = toPence(o.total_amount) - toPence(o.refunded_amount)
    const group = used.length ? withV : without
    group.orders += 1
    group.net += net
    used.forEach((v, n) => {
      // An order with several vouchers is shared between them, so no pound is counted twice.
      const share = Math.floor(net / used.length) + (n < net % used.length ? 1 : 0)
      const batch = v.vouchers?.voucher_batches
      const source = batch?.voucher_booklets ? `Booklet: ${batch.voucher_booklets.title}` : ISSUED[batch?.issuance_mode ?? ''] ?? 'Other'
      const name = v.vouchers?.voucher_campaigns?.name ?? 'Unknown campaign'
      for (const [map, key] of [[campaigns, name], [sources, source]] as const) if (!map.has(key)) map.set(key, { redeemed: 0, discount: 0, net: 0 })
      for (const t of [campaigns.get(name)!, sources.get(source)!, all]) { t.redeemed += 1; t.discount += v.discount_pence; t.net += share }
      if (v.state === 'refunded') returned += 1
    })
  }
  const avg = (g: typeof withV) => (g.orders ? Math.round(g.net / g.orders) : 0)
  const table = (id: string, title: string, label: string, map: Map<string, V>): Section => ({
    id, title, columns: [col('name', label, 'text'), col('redeemed', 'Redeemed', 'int'), col('discount', 'Discount given'), col('net', 'Net sales from these orders')],
    rows: [...map].map(([name, v]) => ({ name, ...v })).sort((a, b) => b.redeemed - a.redeemed || b.discount - a.discount),
    total: { name: 'Total', ...all }, thermal: ['name', 'redeemed'], empty: 'No vouchers redeemed in this period.',
  })
  return {
    id: 'vouchers', title: 'Vouchers & Booklets Report',
    kpis: [
      { label: 'Vouchers redeemed', value: all.redeemed, kind: 'int' },
      { label: 'Orders with a voucher', value: withV.orders, kind: 'int' },
      { label: '% of orders with a voucher', value: pct(withV.orders, withV.orders + without.orders), kind: 'pct' },
      { label: 'Voucher discounts', value: -all.discount, kind: 'money' },
      { label: 'Given back after a refund or cancellation', value: returned, kind: 'int' },
      { label: 'Net sales from voucher orders', value: withV.net, kind: 'money', strong: true },
    ],
    sections: [
      table('campaigns', 'By campaign', 'Campaign', campaigns),
      table('sources', 'By booklet or how it was given out', 'Source', sources),
      {
        id: 'comparison', title: 'Voucher orders compared', columns: [col('group', 'Orders', 'text'), col('orders', 'Count', 'int'), col('net', 'Net sales'), col('aov', 'Avg order')],
        rows: [{ group: 'With a voucher', ...withV, aov: avg(withV) }, { group: 'Without', ...without, aov: avg(without) }],
      },
    ],
    notes: [
      'Net sales here are what each order placed in the period was charged, less everything refunded on it since. The Sales report takes refunds off on the day they were issued, so the two can differ.',
      'An order that used several vouchers has its sales shared equally between them.',
      'A voucher given back after a refund or cancellation is still counted here, because its discount was given. Voucher Analytics leaves those out.',
    ],
  }
}

/** What the outstanding points would take off orders at the money-off rate, in pence. */
export const pointsLiability = (l: ReportLoyalty | undefined) => (l?.pointsPerPound ? Math.round((l.outstandingPoints * 100) / l.pointsPerPound) : null)

export function loyaltyReport(input: ReportInput): ReportDoc {
  const l = input.loyalty ?? { transactions: [], outstandingPoints: 0, accounts: 0, pointsPerPound: null }
  type Move = 'earned' | 'clawed' | 'spent' | 'returned' | 'added' | 'removed'
  const m: Record<Move, { count: number; points: number }> = {
    earned: { count: 0, points: 0 }, clawed: { count: 0, points: 0 }, spent: { count: 0, points: 0 },
    returned: { count: 0, points: 0 }, added: { count: 0, points: 0 }, removed: { count: 0, points: 0 },
  }
  for (const t of l.transactions) {
    // Staff changes have no order; a refund clawback or a returned reward does.
    const key: Move = t.type === 'earn' ? 'earned' : t.type === 'admin_debit' ? (t.order_id ? 'clawed' : 'removed')
      : t.type === 'admin_credit' ? (t.order_id ? 'returned' : 'added') : 'spent'
    m[key].count += 1
    m[key].points += t.points
  }
  const liability = pointsLiability(l)
  const rewards = salesTotals(input).discountsBy.rewards
  const row = (type: string, k: Move) => ({ type, ...m[k] })
  return {
    id: 'loyalty', title: 'Loyalty Points & Rewards Report',
    kpis: [
      { label: 'Points awarded (after refund clawbacks)', value: m.earned.points + m.clawed.points, kind: 'int' },
      { label: 'Points spent on rewards', value: 0 - m.spent.points - m.returned.points, kind: 'int' },
      { label: 'Reward discounts given', value: -rewards, kind: 'money' },
      { label: 'Outstanding points (today)', value: l.outstandingPoints, kind: 'int' },
      { label: 'Customers holding points', value: l.accounts, kind: 'int' },
      ...(liability !== null ? [{ label: 'Points liability (today)', value: liability, kind: 'money' as const, strong: true }] : []),
    ],
    sections: [{
      id: 'movements', title: 'Point movements in this period', columns: [col('type', 'Movement', 'text'), col('count', 'Entries', 'int'), col('points', 'Points', 'int')],
      rows: [
        row('Earned on orders', 'earned'), row('Taken back after a refund', 'clawed'), row('Spent on rewards', 'spent'),
        row('Returned: reward order not paid', 'returned'), row('Added by staff', 'added'), row('Removed by staff', 'removed'),
      ],
      total: { type: 'Net change', count: l.transactions.length, points: l.transactions.reduce((s, t) => s + t.points, 0) }, thermal: ['type', 'points'],
    }],
    notes: [
      l.pointsPerPound
        ? `The liability is what every outstanding point would take off at today's rate of ${l.pointsPerPound.toLocaleString('en-GB')} points per £1. It is an estimate for information and is not deducted from profit.`
        : 'The points rate could not be read, so no liability is shown.',
      'Reward discounts are money-off rewards on paid orders. The value of free-delivery and free-item rewards is not recorded.',
    ],
  }
}

export function driverStats(input: ReportInput) {
  type D = { completed: number; refused: number; failed: number; fees: number; value: number; minutes: number; timed: number }
  const zero = (): D => ({ completed: 0, refused: 0, failed: 0, fees: 0, value: 0, minutes: 0, timed: 0 })
  const map = new Map<string, D>()
  const get = (id: string) => { const d = map.get(id) ?? zero(); map.set(id, d); return d }
  for (const o of input.orders) {
    if (o.refused_by_driver_id) get(o.refused_by_driver_id).refused += 1
    if (!o.driver_id) continue
    const d = get(o.driver_id)
    if (o.status === 'delivered') {
      const m = orderMoney(o)
      d.completed += 1
      d.fees += m.delivery
      d.value += m.total
      // updated_at is the repo's delivery time (no delivered_at column): see lib/driver/view.ts.
      if (o.accepted_at && o.updated_at) {
        const mins = (Date.parse(o.updated_at) - Date.parse(o.accepted_at)) / 60_000
        if (mins > 0 && mins < 24 * 60) { d.minutes += mins; d.timed += 1 }
      }
    } else if (o.status === 'failed' || o.status === 'returned' || o.delivery_status === 'failed') {
      d.failed += 1
    }
  }
  return [...map].map(([id, d]) => ({ id, name: input.driverNames[id] ?? 'Unknown driver', ...d, avgMinutes: d.timed ? d.minutes / d.timed : null }))
    .sort((a, b) => b.completed - a.completed)
}

export function driverSection(input: ReportInput): Section {
  const rows = driverStats(input)
  const sum = (k: 'completed' | 'refused' | 'failed' | 'fees' | 'value') => rows.reduce((s, r) => s + r[k], 0)
  return {
    id: 'drivers', title: 'Per-driver breakdown',
    columns: [col('name', 'Driver', 'text'), col('completed', 'Completed', 'int'), col('refused', 'Refused', 'int'), col('failed', 'Failed/returned', 'int'),
      col('fees', 'Delivery fees'), col('value', 'Order value delivered'), col('avg', 'Avg delivery time', 'minutes')],
    rows: rows.map((r) => ({ name: r.name, completed: r.completed, refused: r.refused, failed: r.failed, fees: r.fees, value: r.value, avg: r.avgMinutes })),
    total: { name: 'Total', completed: sum('completed'), refused: sum('refused'), failed: sum('failed'), fees: sum('fees'), value: sum('value') },
    thermal: ['name', 'completed'], empty: 'No deliveries in this period.',
  }
}

export function driversReport(input: ReportInput): ReportDoc {
  const section = driverSection(input)
  const t = section.total!
  return {
    id: 'drivers', title: 'Drivers Report',
    kpis: [
      { label: 'Completed deliveries', value: t.completed as number, kind: 'int' },
      { label: 'Refused', value: t.refused as number, kind: 'int' },
      { label: 'Failed/returned', value: t.failed as number, kind: 'int' },
      { label: 'Delivery fees collected', value: t.fees as number, kind: 'money' },
      { label: 'Order value delivered', value: t.value as number, kind: 'money', strong: true },
    ],
    sections: [section],
    notes: ['Average delivery time runs from kitchen acceptance to the driver marking the order delivered (approximate: a later edit to the order can move it).'],
  }
}

export function dayEndReport(input: ReportInput): ReportDoc {
  const vat = input.vatRate !== null
  const p = profitAndLoss(input)
  const t = p.sales
  const sales = input.orders.filter(isSale).sort((a, b) => a.created_at.localeCompare(b.created_at))
  const cancelled = input.orders.filter((o) => o.status === 'cancelled' && !isSale(o)).length
  const expensesGross = input.expenses.reduce((s, e) => s + e.amount_pence, 0)
  const settlement = sales.reduce((s, o) => s + (o.stripe_payment_intent_id ? toPence(o.total_amount) : 0), 0) - p.stripeFees - t.refunds
  return {
    id: 'day_end', title: 'Day End Report (Z-Report)',
    kpis: [
      { label: 'First order', value: sales[0] ? londonTime(sales[0].created_at) : '—', kind: 'text' },
      { label: 'Last order', value: sales.length ? londonTime(sales[sales.length - 1].created_at) : '—', kind: 'text' },
      { label: 'Orders', value: t.orders, kind: 'int' },
      { label: 'Collection', value: t.collection, kind: 'int' },
      { label: 'Delivery', value: t.delivery, kind: 'int' },
      { label: 'Cancelled/rejected', value: cancelled, kind: 'int' },
      { label: 'Gross food sales', value: t.grossSales - t.deliveryFees - t.discountsBy.deliveryVouchers, kind: 'money' },
      { label: 'Deals & discounts on food', value: t.discountsBy.deliveryVouchers - t.discounts, kind: 'money' },
      { label: 'Delivery fees collected', value: t.deliveryFees, kind: 'money' },
      { label: 'Gross sales (inc. VAT)', value: t.takings, kind: 'money' },
      { label: `Refunds processed (${t.refundCount})`, value: -t.refunds, kind: 'money' },
      { label: 'Net sales (inc. VAT)', value: t.netSales, kind: 'money', strong: true },
      ...(vat ? [{ label: `Output VAT (${input.vatRate}%, net)`, value: t.netVat, kind: 'money' as const }, { label: 'Net revenue (ex-VAT)', value: t.exVatNet, kind: 'money' as const }] : []),
      { label: 'Stripe fees', value: -p.stripeFees, kind: 'money' },
      { label: 'Est. Stripe settlement', value: settlement, kind: 'money' },
      { label: `Expenses logged (${input.expenses.length})`, value: -expensesGross, kind: 'money' },
      ...(p.inputVat ? [{ label: 'Reclaimable VAT on expenses', value: p.inputVat, kind: 'money' as const }] : []),
      { label: 'Net profit (day)', value: p.profit, kind: 'money', strong: true },
    ],
    sections: [
      {
        id: 'expenses', title: 'Expenses logged today', columns: [col('category', 'Category', 'text'), col('amount', 'Amount paid')],
        rows: p.expensesByCategory.map((c) => ({ category: categoryLabel(c.category), amount: c.gross })), total: { category: 'Total', amount: expensesGross },
        thermal: ['category', 'amount'], empty: 'No expenses logged today.',
      },
      driverSection(input),
    ],
    notes: [
      ...earlierRefundNote(input),
      ...(p.missingFees ? [feeNote(p.missingFees)] : []),
      vat ? 'Net profit is ex-VAT, after Stripe fees and expenses (net of reclaimable VAT).' : 'Net profit is after Stripe fees and expenses.',
    ],
    missingFees: p.missingFees,
  }
}

export const BUILDERS: Record<ReportId, (input: ReportInput) => ReportDoc> = {
  day_end: dayEndReport, sales: salesReport, pnl: pnlReport, refunds: refundsReport, stripe: stripeReport, deals: dealsReport, drivers: driversReport,
  vouchers: voucherReport, loyalty: loyaltyReport,
}
