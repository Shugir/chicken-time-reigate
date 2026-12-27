import { describe, it, expect } from 'vitest'
import {
  dayEndReport, discountSplit, loyaltyReport, paidExtras, upgradeStats, voucherReport, dealStats, dealsReport, driverStats, orderMoney, pnlReport, profitAndLoss, refundsReport, salesByBucket, salesReport,
  salesTotals, stripeReport, type ReportInput, type ReportOrder, type ReportRefund,
} from './engine'

let seq = 0
const order = (p: Partial<ReportOrder> = {}): ReportOrder => ({
  id: `o${++seq}`, short_ref: `REF${seq}`, created_at: '2026-12-01T12:00:00Z', updated_at: null, accepted_at: null,
  status: 'delivered', order_type: 'delivery', total_amount: 12, delivery_fee: 2, stripe_payment_intent_id: 'pi', stripe_fee_pence: 30,
  driver_id: null, refused_by_driver_id: null, delivery_status: null, applied_deals: null,
  order_items: [{ quantity: 1, unit_price: 10, item_name: 'Wings', menu_item_id: 'm1', deal_id: null, deal_instance: null, deal_unit_price: null }],
  ...p,
})
const refund = (p: Partial<ReportRefund> = {}): ReportRefund => ({
  id: `r${++seq}`, created_at: '2026-12-01T13:00:00Z', amount_pence: 600, refund_type: 'custom', reason: 'Missing item',
  issued_by_email: 'm@x', stripe_refund_id: 're_1', orders: { short_ref: 'REF1', customer_name: 'Sam' }, ...p,
})
const input = (p: Partial<ReportInput> = {}): ReportInput => ({
  range: { from: '2026-12-01', to: '2026-12-01' }, bucket: 'day', vatRate: 20, orders: [], refunds: [], expenses: [],
  driverNames: { d1: 'Dee', d2: 'Raj' }, dealNames: { deal1: 'Bucket for 2' }, itemCategories: { m1: 'Chicken' }, ...p,
})
const kpi = (doc: { kpis: { label: string; value: unknown }[] }, label: string) => doc.kpis.find((k) => k.label.startsWith(label))?.value

describe('orderMoney', () => {
  it('splits a charge into food before discount, discount and delivery, in pence', () => {
    // £15 of food, £2 delivery, charged £14.10 → £2.90 of discounts.
    expect(orderMoney(order({ total_amount: 14.1, delivery_fee: 2, order_items: [{ quantity: 3, unit_price: 5, item_name: 'x', menu_item_id: null, deal_id: null, deal_instance: null, deal_unit_price: null }] })))
      .toEqual({ total: 1410, delivery: 200, grossFood: 1500, discount: 290 })
  })
  it('never invents a negative discount when line prices are missing', () => {
    expect(orderMoney(order({ total_amount: 24.5, delivery_fee: null, order_items: [] }))).toEqual({ total: 2450, delivery: 0, grossFood: 2450, discount: 0 })
  })
})

describe('sales and HMRC VAT', () => {
  it('counts only money taken, like lib/admin/pipeline (no pending holds, no cancelled)', () => {
    const t = salesTotals(input({ orders: [order(), order({ status: 'pending_approval' }), order({ status: 'cancelled' }), order({ status: 'preparing', order_type: 'pickup', delivery_fee: 0, total_amount: 10 })] }))
    expect(t).toMatchObject({ orders: 2, collection: 1, delivery: 1, takings: 2200, deliveryFees: 200, grossSales: 2200, discounts: 0 })
  })

  it('an order cancelled after it was charged is a sale, so its refund nets to zero (a released card hold is not)', () => {
    const charged = order({ status: 'cancelled', total_amount: 49.82, stripe_payment_intent_id: 'pi_c', refunded_amount: 49.82 })
    const accepted = order({ status: 'cancelled', total_amount: 10, stripe_payment_intent_id: 'pi_a', accepted_at: '2026-12-01T12:01:00Z' })
    const released = order({ status: 'cancelled', total_amount: 30, stripe_payment_intent_id: 'pi_r', accepted_at: null, refunded_amount: 0 })
    const unpaid = order({ status: 'cancelled', total_amount: 5, stripe_payment_intent_id: null, refunded_amount: 5 })
    const t = salesTotals(input({ orders: [charged, accepted, released, unpaid], refunds: [refund({ amount_pence: 4982 })] }))
    expect(t).toMatchObject({ orders: 2, takings: 5982, refunds: 4982 })
    expect(t.netSales).toBe(1000)
  })

  it('VAT is the inclusive portion of each charge and refund; net VAT due = output − refund VAT', () => {
    const t = salesTotals(input({ orders: [order({ total_amount: 12 })], refunds: [refund({ amount_pence: 600 })] }))
    expect(t.outputVat).toBe(200)
    expect(t.refundVat).toBe(100)
    expect(t.netVat).toBe(100)
    expect(t.netSales).toBe(600)
    expect(t.exVatNet).toBe(500)
  })

  it('no VAT at all when VAT display is off', () => {
    const t = salesTotals(input({ vatRate: null, orders: [order()] }))
    expect(t).toMatchObject({ outputVat: 0, netVat: 0, exVatNet: 1200 })
    expect(salesReport(input({ vatRate: null, orders: [order()] })).sections[0].columns.map((c) => c.key)).not.toContain('outvat')
  })

  it('a 00:30 BST order lands on the London day in the breakdown', () => {
    const rows = salesByBucket(input({
      range: { from: '2026-07-14', to: '2026-07-15' },
      orders: [order({ created_at: '2026-07-14T23:30:00Z' }), order({ created_at: '2026-07-14T10:00:00Z' })],
    }))
    expect(rows.map((r) => [r.key, r.totals.orders])).toEqual([['2026-07-14', 1], ['2026-07-15', 1]])
  })

  it('period rows sum exactly to the totals row', () => {
    const doc = salesReport(input({
      range: { from: '2026-12-01', to: '2026-12-03' },
      orders: [order({ total_amount: 9.99 }), order({ created_at: '2026-12-02T12:00:00Z', total_amount: 7.77 }), order({ created_at: '2026-12-03T12:00:00Z', total_amount: 3.33 })],
    }))
    const s = doc.sections[0]
    expect(s.rows.reduce((a, r) => a + (r.outvat as number), 0)).toBe(s.total!.outvat)
    expect(doc.sections.find((x) => x.id === 'categories')!.rows[0]).toEqual({ category: 'Chicken', qty: 3, value: 3000 })
  })
})

describe('profit & loss', () => {
  const base = () => input({
    orders: [order({ total_amount: 120, delivery_fee: 0, stripe_fee_pence: 200, order_items: [{ quantity: 1, unit_price: 120, item_name: 'Feast', menu_item_id: 'm1', deal_id: null, deal_instance: null, deal_unit_price: null }] })],
    refunds: [refund({ amount_pence: 1200 })],
    expenses: [
      { expense_date: '2026-12-01', category: 'food_stock', amount_pence: 6000, vat_pence: 1000 },
      { expense_date: '2026-12-01', category: 'rent_rates', amount_pence: 2000, vat_pence: 0 },
    ],
  })

  it('VAT registered: net revenue ex-VAT, less fees, less expenses net of input VAT', () => {
    const p = profitAndLoss(base())
    // Takings 12000 − refunds 1200 = 10800; VAT 2000 − 200 = 1800 → ex-VAT 9000.
    expect(p.netRevenue).toBe(10800)
    expect(p.netRevenueExVat).toBe(9000)
    expect(p.stripeFees).toBe(200)
    expect(p.expensesTotal).toBe(5000 + 2000)
    expect(p.profit).toBe(9000 - 200 - 7000)
    expect(p.marginPct).toBeCloseTo((1800 / 9000) * 100)
    expect(p.inputVat).toBe(1000)
    expect(p.vatPayable).toBe(1800 - 1000)
  })

  it('not registered: no VAT lines, expenses at full cost', () => {
    const p = profitAndLoss({ ...base(), vatRate: null })
    expect(p.netRevenueExVat).toBe(10800)
    expect(p.expensesTotal).toBe(8000)
    expect(p.vatPayable).toBe(0)
    expect(pnlReport({ ...base(), vatRate: null }).sections.map((s) => s.id)).toEqual(['statement'])
  })

  it('refundable VAT is labelled as such', () => {
    const doc = pnlReport({ ...base(), expenses: [{ expense_date: '2026-12-01', category: 'equipment_maintenance', amount_pence: 60000, vat_pence: 10000 }] })
    expect(doc.sections.find((s) => s.id === 'vat')!.total).toEqual({ line: 'Net VAT refundable from HMRC', amount: 10000 - 1800 })
  })

  it('flags orders without a synced Stripe fee instead of guessing', () => {
    const doc = pnlReport(input({ orders: [order({ stripe_fee_pence: null }), order()] }))
    expect(doc.missingFees).toBe(1)
    expect(kpi(doc, 'Stripe fees')).toBe(-30)
  })
})

describe('refunds report', () => {
  it('counts by type and reason, and refunds as % of gross sales', () => {
    const doc = refundsReport(input({
      orders: [order({ total_amount: 20, delivery_fee: 0, order_items: [] })],
      refunds: [refund({ refund_type: 'full', amount_pence: 1000 }), refund({ refund_type: 'delivery', amount_pence: 200, reason: 'Late' }), refund({ refund_type: 'items', amount_pence: 300 })],
    }))
    expect(kpi(doc, 'Total refunded')).toBe(1500)
    expect(kpi(doc, 'Full')).toBe(1)
    expect(kpi(doc, 'Delivery-fee')).toBe(1)
    expect(kpi(doc, 'Refunds as %')).toBe(75)
    expect(doc.sections.find((s) => s.id === 'reasons')!.rows[0]).toEqual({ reason: 'Missing item', count: 2, amount: 1300 })
    expect(doc.sections.find((s) => s.id === 'audit')!.rows[0]).toMatchObject({ ref: '#REF1', stripe: 're_1', customer: 'Sam', by: 'm@x', amount: 1000 })
  })
})

describe('stripe report', () => {
  it('uses actual fees only; effective rate over synced orders; settlement = gross − fees − refunds', () => {
    const doc = stripeReport(input({
      orders: [order({ total_amount: 10, stripe_fee_pence: 40 }), order({ total_amount: 30, stripe_fee_pence: null }), order({ stripe_payment_intent_id: null }), order({ status: 'pending_approval' })],
      refunds: [refund({ amount_pence: 500 })],
    }))
    expect(kpi(doc, 'Successful charges')).toBe(2)
    expect(kpi(doc, 'Gross charged')).toBe(4000)
    expect(kpi(doc, 'Stripe fees')).toBe(-40)
    expect(kpi(doc, 'Effective fee rate')).toBe(4)
    expect(kpi(doc, 'Net Stripe settlement')).toBe(4000 - 40 - 500)
    expect(doc.missingFees).toBe(1)
    expect(doc.sections[1].rows.map((r) => r.status)).toEqual(['Actual', 'Not synced'])
  })
})

describe('deals', () => {
  const dealLine = (p: Partial<NonNullable<ReportOrder['order_items']>[number]>) => ({ quantity: 1, unit_price: 6, item_name: 'x', menu_item_id: null, deal_id: 'deal1', deal_instance: 1, deal_unit_price: null, ...p })
  it('boxes, value before discount, discount and net per deal', () => {
    const s = dealStats(input({
      orders: [
        // Two boxes sold at £15 each; contents are 4 lines worth £10 each at menu price.
        order({ total_amount: 30, delivery_fee: 0, order_items: [dealLine({ unit_price: 10, deal_unit_price: 15 }), dealLine({ unit_price: 10 }), dealLine({ unit_price: 10, deal_instance: 2 }), dealLine({ unit_price: 10, deal_instance: 2 })] }),
        order({ total_amount: 10, delivery_fee: 0 }),
      ],
    }))
    expect(s.totalOrders).toBe(2)
    expect(s.deals[0]).toMatchObject({ name: 'Bucket for 2', redemptions: 2, gross: 4000, net: 3000 })
    expect([...s.trend.values()][0]).toEqual({ redemptions: 2, discount: 1000, net: 3000 })
  })
  it('uses each box’s own price when boxes of one deal cost different amounts', () => {
    const s = dealStats(input({
      orders: [order({ total_amount: 45, delivery_fee: 0, order_items: [dealLine({ unit_price: 30, deal_unit_price: 20 }), dealLine({ unit_price: 30, deal_instance: 2, deal_unit_price: 25 })] })],
    }))
    expect(s.deals[0]).toMatchObject({ redemptions: 2, gross: 6000, net: 4500 })
  })
  it('counts every box when one cart line held several', () => {
    const s = dealStats(input({
      orders: [order({ total_amount: 40, delivery_fee: 0, applied_deals: [{ deal_id: 'deal1', name: 'B', savings: 0, boxes: 2, paid: 40 }], order_items: [dealLine({ quantity: 4, unit_price: 14, deal_unit_price: 20 })] })],
    }))
    expect(s.deals[0]).toMatchObject({ redemptions: 2, gross: 5600, net: 4000 })
  })
  it('gives a deal matched from loose items its revenue, every time it matched', () => {
    const matched = { deal_id: 'deal1', name: 'B', savings: 5, boxes: 1, paid: 25 }
    const s = dealStats(input({ orders: [order({ total_amount: 50, delivery_fee: 0, applied_deals: [matched, matched] })] }))
    expect(s.deals[0]).toMatchObject({ redemptions: 2, gross: 6000, net: 5000 })
  })
  it('report: discount = value − net, share of orders and average order value', () => {
    const doc = dealsReport(input({
      orders: [
        order({ total_amount: 18, delivery_fee: 0, order_items: [dealLine({ unit_price: 10, deal_unit_price: 15 }), dealLine({ unit_price: 10 })] }),
        order(), order(), order(),
      ],
    }))
    expect(doc.sections[0].rows[0]).toEqual({ name: 'Bucket for 2', redemptions: 1, gross: 2000, discount: 500, net: 1500, aov: 1800, share: 25 })
    expect(kpi(doc, '% of orders')).toBe(25)
  })
})

describe('drivers', () => {
  it('completed, refused, failed, fees, value and average delivery minutes per driver', () => {
    const rows = driverStats(input({
      orders: [
        order({ driver_id: 'd1', accepted_at: '2026-12-01T12:00:00Z', updated_at: '2026-12-01T12:30:00Z' }),
        order({ driver_id: 'd1', accepted_at: '2026-12-01T12:00:00Z', updated_at: '2026-12-01T12:50:00Z', total_amount: 20, delivery_fee: 3 }),
        order({ driver_id: 'd1', status: 'returned' }),
        order({ driver_id: 'd2', refused_by_driver_id: 'd1', status: 'dispatched' }),
      ],
    }))
    expect(rows.find((r) => r.name === 'Dee')).toMatchObject({ completed: 2, refused: 1, failed: 1, fees: 500, value: 3200, avgMinutes: 40 })
    expect(rows.find((r) => r.name === 'Raj')).toMatchObject({ completed: 0, failed: 0 })
  })
})

describe('day end', () => {
  it('closes out one day: first/last order, counts, settlement, expenses and profit', () => {
    const doc = dayEndReport(input({
      orders: [order({ created_at: '2026-12-01T11:05:00Z' }), order({ created_at: '2026-12-01T21:45:00Z', order_type: 'pickup', delivery_fee: 0, total_amount: 10 }), order({ status: 'cancelled' })],
      refunds: [refund({ amount_pence: 200 })],
      expenses: [{ expense_date: '2026-12-01', category: 'packaging', amount_pence: 1200, vat_pence: 200 }],
    }))
    expect(kpi(doc, 'First order')).toBe('11:05')
    expect(kpi(doc, 'Last order')).toBe('21:45')
    expect(kpi(doc, 'Cancelled')).toBe(1)
    expect(kpi(doc, 'Collection')).toBe(1)
    expect(kpi(doc, 'Est. Stripe settlement')).toBe(2200 - 60 - 200)
    expect(kpi(doc, 'Expenses logged')).toBe(-1200)
    expect(doc.sections.map((s) => s.id)).toEqual(['expenses', 'drivers'])
  })
})

// ---- Discounts by source, vouchers, upgrades and points --------------------------------

const voucher = (discount_pence: number, offer_type = 'fixed_cart', p: { name?: string; booklet?: string; mode?: string; state?: string } = {}) => ({
  state: p.state ?? 'redeemed', discount_pence,
  vouchers: {
    voucher_campaigns: { name: p.name ?? 'Welcome', offer_type },
    voucher_batches: { issuance_mode: p.mode ?? 'single_customer', voucher_booklets: p.booklet ? { title: p.booklet } : null },
  },
})
const line = (unit_price: number, p: Record<string, unknown> = {}) => ({
  quantity: 1, unit_price, item_name: 'Wings', menu_item_id: null, deal_id: null, deal_instance: null, deal_unit_price: null, ...p,
})

describe('discounts by source', () => {
  it('splits one order between deal, voucher, promo and reward, and the parts add up to the whole gap', () => {
    // £50 of food: £5 deal, £4 voucher, £3 promo, £2 reward; £2.50 delivery less a £1 delivery voucher.
    const o = order({
      total_amount: 37.5, delivery_fee: 1.5, discount_applied: 7, points_redeemed: 200,
      applied_deals: [{ deal_id: 'deal1', name: 'B', savings: 5, boxes: 1, paid: 25 }],
      voucher_redemptions: [voucher(400), voucher(100, 'free_delivery')], order_items: [line(50)],
    })
    expect(discountSplit(o)).toEqual({ deals: 500, vouchers: 500, deliveryVouchers: 100, promos: 300, rewards: 200, other: 0 })
    const t = salesTotals(input({ orders: [o] }))
    expect(t).toMatchObject({ grossSales: 5250, discounts: 1500, takings: 3750, deliveryFees: 150 })
    expect(t.grossSales - t.discounts).toBe(t.takings)
  })
  it('never attributes more than was taken off, and names what nothing explains', () => {
    expect(discountSplit(order({ total_amount: 10, delivery_fee: 0, discount_applied: 9, order_items: [line(12)] }))).toMatchObject({ promos: 200, other: 0 })
    expect(discountSplit(order({ total_amount: 10, delivery_fee: 0, order_items: [line(12)] }))).toMatchObject({ promos: 0, other: 200 })
  })
  it('the sales report and P&L list the sources, and they total the discounts', () => {
    const i = input({ orders: [order({ total_amount: 8, delivery_fee: 0, discount_applied: 2, voucher_redemptions: [voucher(200)] })] })
    const s = salesReport(i).sections.find((x) => x.id === 'discounts')!
    expect(s.rows.find((r) => r.source === 'Vouchers')).toEqual({ source: 'Vouchers', amount: 200 })
    expect(s.total!.amount).toBe(200)
    const rows = pnlReport(i).sections[0].rows
    expect(rows.find((r) => r.line === 'Less: Vouchers')!.amount).toBe(-200)
    const upTo = rows.findIndex((r) => r.line === 'Gross sales (inc. VAT)')
    expect(rows.slice(0, upTo).reduce((a, r) => a + (r.amount as number), 0)).toBe(rows[upTo].amount)
  })
  it('Day End lines add up to gross sales with a delivery voucher', () => {
    const doc = dayEndReport(input({ orders: [order({ total_amount: 10.5, delivery_fee: 0.5, voucher_redemptions: [voucher(150, 'free_delivery')] })] }))
    const from = doc.kpis.findIndex((k) => k.label === 'Gross food sales')
    const to = doc.kpis.findIndex((k) => k.label === 'Gross sales (inc. VAT)')
    expect(doc.kpis.slice(from, to).reduce((a, k) => a + (k.value as number), 0)).toBe(1050)
  })
})

describe('sales by category', () => {
  it('finds the category by item name, because checkout does not save the menu item id', () => {
    const doc = salesReport(input({
      orders: [order({ total_amount: 14, delivery_fee: 0, order_items: [line(9, { item_name: ' wings ' }), line(5, { item_name: 'Gone' })] })],
      menuByName: { wings: { category: 'Chicken', free: null } },
    }))
    const s = doc.sections.find((x) => x.id === 'categories')!
    expect(s.rows).toEqual([{ category: 'Chicken', qty: 1, value: 900 }, { category: 'Uncategorised', qty: 1, value: 500 }])
    expect(s.total).toEqual({ category: 'Total', qty: 2, value: 1400 })
  })
})

describe('paid upgrades', () => {
  const extras = [{ name: 'BBQ', price: 1, qty: 2, category: 'dips' }, { name: 'Cheese', price: 0.5 }, { name: 'Salad', price: 0 }]
  it('leaves out free units, dearest first, and zero-priced options', () => {
    expect(paidExtras(extras, { dips: 1 })).toEqual([{ name: 'BBQ', pence: 100, qty: 1 }, { name: 'Cheese', pence: 50, qty: 1 }])
    expect(paidExtras(null, null)).toEqual([])
  })
  it('totals upgrades by line quantity and says how much of it is inside deals', () => {
    const s = upgradeStats(input({
      orders: [
        order({ order_items: [line(12, { quantity: 2, extras })] }),
        order({ order_items: [line(12, { deal_id: 'deal1', extras: [{ name: 'Cheese', price: 0.5 }] })] }),
        order({ status: 'pending_approval', order_items: [line(12, { extras })] }),
      ],
      menuByName: { wings: { category: null, free: { dips: 1 } } },
    }))
    expect(s.total).toBe(350)
    expect(s.inDeals).toBe(50)
    expect(s.rows[0]).toEqual({ name: 'BBQ', qty: 2, value: 200 })
  })
})

describe('voucher report', () => {
  const doc = voucherReport(input({
    orders: [
      order({ total_amount: 10.01, delivery_fee: 0, refunded_amount: 2, voucher_redemptions: [voucher(200), voucher(300, 'fixed_cart', { name: 'Page 2', booklet: 'Student book' })] }),
      order({ total_amount: 20, delivery_fee: 0, refunded_amount: 20, voucher_redemptions: [voucher(100, 'fixed_cart', { state: 'refunded' })] }),
      order(), order({ status: 'cancelled', voucher_redemptions: [voucher(900)] }),
    ],
  }))
  it('counts redemptions on paid orders only and shares each order between its vouchers', () => {
    expect(kpi(doc, 'Vouchers redeemed')).toBe(3)
    expect(kpi(doc, 'Orders with a voucher')).toBe(2)
    expect(kpi(doc, 'Voucher discounts')).toBe(-600)
    expect(kpi(doc, 'Given back')).toBe(1)
    const campaigns = doc.sections.find((s) => s.id === 'campaigns')!
    expect(campaigns.rows.find((r) => r.name === 'Page 2')).toEqual({ name: 'Page 2', redeemed: 1, discount: 300, net: 400 })
    expect(campaigns.total).toEqual({ name: 'Total', redeemed: 3, discount: 600, net: 801 })
  })
  it('groups by booklet, or by how the voucher was given out', () => {
    const rows = doc.sections.find((s) => s.id === 'sources')!.rows
    expect(rows.map((r) => r.name)).toEqual(expect.arrayContaining(['Booklet: Student book', 'Sent to customers']))
  })
})

describe('loyalty report', () => {
  const at = '2026-12-01T12:00:00Z'
  const tx = (points: number, type: string, order_id: string | null = null) => ({ created_at: at, points, type, order_id })
  const doc = loyaltyReport(input({
    orders: [order({ total_amount: 9, delivery_fee: 0, points_redeemed: 100 })],
    loyalty: {
      transactions: [tx(500, 'earn', 'o1'), tx(-120, 'admin_debit', 'o1'), tx(-30, 'admin_debit'), tx(50, 'admin_credit'), tx(-300, 'reward_redeem', 'o2'), tx(300, 'admin_credit', 'o2'), tx(-100, 'reward_redeem', 'o3')],
      outstandingPoints: 12_345, accounts: 7, pointsPerPound: 100,
    },
  }))
  it('awards are net of refund clawbacks, spending net of returned rewards', () => {
    expect(kpi(doc, 'Points awarded')).toBe(380)
    expect(kpi(doc, 'Points spent')).toBe(100)
    expect(kpi(doc, 'Reward discounts')).toBe(-100)
    const rows = doc.sections.find((s) => s.id === 'movements')!.rows
    expect(rows.reduce((a, r) => a + (r.points as number), 0)).toBe(500 - 120 - 30 + 50 - 300 + 300 - 100)
  })
  it('values what customers still hold at the money-off rate', () => {
    expect(kpi(doc, 'Outstanding points')).toBe(12_345)
    expect(kpi(doc, 'Points liability')).toBe(12_345)
  })
})

describe('counts that must not overlap', () => {
  it('Day End: a charged-then-cancelled order is a sale, not also a cancellation; settlement is card money only', () => {
    const doc = dayEndReport(input({ orders: [
      order({ status: 'cancelled', accepted_at: '2026-12-01T12:01:00Z', total_amount: 10 }), order({ status: 'cancelled' }),
      order({ stripe_payment_intent_id: null, total_amount: 5 }),
    ] }))
    expect(kpi(doc, 'Orders')).toBe(2)
    expect(kpi(doc, 'Cancelled')).toBe(1)
    expect(kpi(doc, 'Est. Stripe settlement')).toBe(1000 - 30)
  })
  it('the Stripe report says when paid orders have no card payment on record', () => {
    const notes = stripeReport(input({ orders: [order(), order({ stripe_payment_intent_id: null, total_amount: 5 })] })).notes.join(' ')
    expect(notes).toContain('1 paid order (£5.00) has no Stripe payment on record')
  })
})
