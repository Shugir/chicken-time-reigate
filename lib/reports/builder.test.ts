import { describe, it, expect } from 'vitest'
import {
  BLOCK_TYPES, EXECUTIVE_ROWS, STARTER_PRESETS, addBlock, availableBlocks, builderParts, composeReport, moveBlock, pageClass,
  parseConfig, parseTemplate, periodFromPick, pickFromPeriod, removeBlock, type BuilderConfig, type BuilderParts,
} from './builder'
import { salesTotals, profitAndLoss, type ReportInput, type ReportOrder } from './engine'

const config = (p: Partial<BuilderConfig> = {}): BuilderConfig => ({
  version: 1, title: 'Monthly pack', subtitle: '', showStore: true, showVatNumber: true, orientation: 'portrait', density: 'detailed',
  period: { preset: 'monthly' }, blocks: [{ type: 'kpis', kpis: ['net_sales', 'order_count'] }, { type: 'pnl' }], footerNote: '', ...p,
})
const store = { name: 'New Chicken Time', address: '1 High St', phone: '01737 000000', vatNumber: 'GB1', vatRate: 20 }

describe('parseConfig', () => {
  it('accepts every starter preset as-is', () => {
    for (const p of STARTER_PRESETS) expect(parseConfig(p.config), p.id).toEqual({ ok: true, value: p.config })
  })
  it('trims text and fills defaults', () => {
    const r = parseConfig({ title: '  Pack  ', period: { preset: 'daily' }, blocks: [{ type: 'kpis' }, { type: 'sales' }] })
    expect(r.ok && r.value).toMatchObject({
      title: 'Pack', subtitle: '', orientation: 'portrait', density: 'detailed', showStore: true, showVatNumber: true,
      blocks: [{ type: 'kpis', kpis: ['gross_sales', 'net_sales', 'refunds', 'stripe_fees', 'expenses', 'net_profit'] }, { type: 'sales', bucket: 'day' }],
    })
  })
  it.each([
    [{ title: '' }, /title/],
    [{ title: 'x'.repeat(121) }, /title/],
    [{ orientation: 'sideways' }, /portrait or landscape/],
    [{ density: 'loud' }, /executive or detailed/],
    [{ blocks: [] }, /at least one block/],
    [{ blocks: [{ type: 'pie_chart' }] }, /Unknown report block/],
    [{ blocks: [{ type: 'pnl' }, { type: 'pnl' }] }, /twice/],
    [{ blocks: [{ type: 'kpis', kpis: [] }] }, /at least one KPI/],
    [{ blocks: [{ type: 'kpis', kpis: ['net_sales', 'net_sales'] }] }, /each once/],
    [{ blocks: [{ type: 'sales', bucket: 'hour' }] }, /day, week or month/],
    [{ period: { preset: 'fortnight' } }, /period/],
    [{ period: { preset: 'custom', from: '2026-12-31', to: '2026-12-01' } }, /custom period/],
    [{ period: { preset: 'monthly', from: '01/12/2026' } }, /YYYY-MM-DD/],
    [{ period: { preset: 'annual', year: 1999 } }, /year/],
    [{ footerNote: 'x'.repeat(1001) }, /Sign-off note/],
  ])('rejects %j', (bad, msg) => {
    const r = parseConfig({ ...config(), ...bad })
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.error).toMatch(msg)
  })
  it('rejects non-objects (a corrupt stored row)', () => {
    expect(parseConfig(null).ok).toBe(false)
    expect(parseConfig('{}').ok).toBe(false)
  })
})

describe('parseTemplate', () => {
  it('needs a name; empty description becomes null', () => {
    expect(parseTemplate({ name: ' Pack ', description: ' ', config: config() })).toMatchObject({ ok: true, value: { name: 'Pack', description: null } })
    expect(parseTemplate({ name: '', config: config() }).ok).toBe(false)
    expect(parseTemplate({ name: 'x'.repeat(81), config: config() }).ok).toBe(false)
    expect(parseTemplate({ name: 'ok', description: 'x'.repeat(301), config: config() }).ok).toBe(false)
    expect(parseTemplate({ name: 'ok', config: { title: '' } }).ok).toBe(false)
  })
})

describe('block list editing', () => {
  const blocks = config({ blocks: [{ type: 'kpis', kpis: ['net_sales'] }, { type: 'pnl' }, { type: 'vat' }] }).blocks
  it('moves up and down, and ignores moves past either end', () => {
    expect(moveBlock(blocks, 1, -1).map((b) => b.type)).toEqual(['pnl', 'kpis', 'vat'])
    expect(moveBlock(blocks, 1, 1).map((b) => b.type)).toEqual(['kpis', 'vat', 'pnl'])
    expect(moveBlock(blocks, 0, -1)).toBe(blocks)
    expect(moveBlock(blocks, 2, 1)).toBe(blocks)
    expect(blocks.map((b) => b.type)).toEqual(['kpis', 'pnl', 'vat']) // never mutates
  })
  it('adds each block once with its defaults, removes by position', () => {
    expect(addBlock(blocks, 'sales').at(-1)).toEqual({ type: 'sales', bucket: 'day' })
    expect(addBlock(blocks, 'pnl')).toBe(blocks)
    expect(removeBlock(blocks, 0).map((b) => b.type)).toEqual(['pnl', 'vat'])
    expect(availableBlocks(blocks)).toEqual(BLOCK_TYPES.filter((t) => !['kpis', 'pnl', 'vat'].includes(t)))
  })
})

describe('periods', () => {
  const now = new Date('2026-12-10T12:00:00Z')
  it('saves only the dates a preset uses, and reopens relative presets on the current month', () => {
    const p = periodFromPick({ preset: 'monthly' }, now)
    expect(p).toMatchObject({ preset: 'monthly', from: '2026-12-01', to: '2026-12-31' })
    expect(pickFromPeriod(p)).toEqual({ preset: 'monthly' })
    expect(pickFromPeriod({ ...p, preset: 'custom', from: '2026-01-01', to: '2026-03-31' })).toEqual({ preset: 'custom', from: '2026-01-01', to: '2026-03-31' })
    expect(pickFromPeriod({ ...p, preset: 'tax_year', taxYear: 2025 })).toEqual({ preset: 'tax_year', taxYear: 2025 })
    expect(periodFromPick({ preset: 'custom', from: '2026-01-01', to: '2026-03-31' }, now)).toMatchObject({ from: '2026-01-01', to: '2026-03-31' })
  })
})

describe('A4 print config', () => {
  it('portrait uses the a4 page, landscape adds the a4l page class', () => {
    expect(pageClass('portrait')).toBe('report-a4')
    expect(pageClass('landscape')).toBe('report-a4 report-a4-landscape')
  })
})

// ---- data ----
let seq = 0
const order = (p: Partial<ReportOrder> = {}): ReportOrder => ({
  id: `o${++seq}`, short_ref: `R${seq}`, created_at: '2026-12-01T12:00:00Z', updated_at: null, accepted_at: null, status: 'delivered',
  order_type: 'delivery', total_amount: 12, delivery_fee: 2, stripe_payment_intent_id: 'pi', stripe_fee_pence: 30, driver_id: 'd1',
  refused_by_driver_id: null, delivery_status: null, applied_deals: null,
  order_items: [{ quantity: 1, unit_price: 10, item_name: 'Wings', menu_item_id: 'm1', deal_id: null, deal_instance: null, deal_unit_price: null }], ...p,
})
const input = (p: Partial<ReportInput> = {}): ReportInput => ({
  range: { from: '2026-12-01', to: '2026-12-31' }, bucket: 'day', vatRate: 20,
  orders: [order(), order({ created_at: '2026-12-09T12:00:00Z', total_amount: 30, stripe_fee_pence: null, driver_id: null, refused_by_driver_id: 'd1', status: 'preparing' })],
  refunds: [{ id: 'r1', created_at: '2026-12-02T10:00:00Z', amount_pence: 600, refund_type: 'items', reason: 'Cold', issued_by_email: 'm@x', stripe_refund_id: 're_1', orders: null }],
  expenses: [{ expense_date: '2026-12-03', category: 'packaging', amount_pence: 1200, vat_pence: 200 }],
  driverNames: { d1: 'Dee' }, dealNames: {}, itemCategories: { m1: 'Chicken' }, ...p,
})

describe('builderParts (combined aggregation)', () => {
  const i = input()
  const parts = builderParts(i)
  it('KPIs agree with the Hub engine', () => {
    const t = salesTotals(i)
    const p = profitAndLoss(i)
    expect(parts.kpis.net_sales.value).toBe(t.netSales)
    expect(parts.kpis.gross_sales.value).toBe(t.grossSales)
    expect(parts.kpis.refunds.value).toBe(-600)
    expect(parts.kpis.vat_collected.value).toBe(t.netVat)
    expect(parts.kpis.net_profit.value).toBe(p.profit)
    expect(parts.kpis.expenses.value).toBe(-1000) // net of reclaimable VAT
    expect(parts.kpis).toMatchObject({ order_count: { value: 2 }, deliveries: { value: 1 }, refused: { value: 1 }, delivery_fees: { value: 400 } })
    expect(parts.missingFees).toBe(1)
  })
  it('discount, deal, voucher, upgrade and points blocks and KPIs come from the same engine', () => {
    const line = { quantity: 1, unit_price: 12, item_name: 'Wings', menu_item_id: 'm1', deal_id: null, deal_instance: null, deal_unit_price: null, extras: [{ name: 'Cheese', price: 2 }] }
    const p = builderParts(input({
      orders: [order({ total_amount: 11, discount_applied: 3, order_items: [line], voucher_redemptions: [{ state: 'redeemed', discount_pence: 300, vouchers: null }] })],
      loyalty: { transactions: [{ points: 90, type: 'earn', order_id: 'o1' }], outstandingPoints: 500, accounts: 1, pointsPerPound: 100 },
    }))
    expect(p.kpis).toMatchObject({
      discounts: { value: -300 }, voucher_discounts: { value: -300 }, vouchers_redeemed: { value: 1 }, upgrade_revenue: { value: 200 },
      points_awarded: { value: 90 }, points_liability: { value: 500 },
    })
    expect(p.sections.discounts[0].total!.amount).toBe(300)
    const doc = composeReport(config({ blocks: BLOCK_TYPES.map((type) => ({ type })) }), p, store).doc
    for (const type of ['discounts', 'upgrades', 'vouchers', 'loyalty']) expect(doc.sections.some((s) => s.id.startsWith(`${type}-`))).toBe(true)
    expect(builderParts(input()).kpis.points_liability.value).toBe('—')
  })
  it('sales breakdowns by day, week and month all total the same period', () => {
    const totals = ['sales_day', 'sales_week', 'sales_month'].map((k) => parts.sections[k][0].total!.net)
    expect(new Set(totals).size).toBe(1)
    expect(parts.sections.sales_month[0].rows).toHaveLength(1)
    expect(parts.sections.sales_week[0].rows).toHaveLength(5)
    expect(parts.sections.sales_day[0].rows).toHaveLength(31)
  })
  it('expenses by category split reclaimable VAT; VAT box only when VAT registered', () => {
    expect(parts.sections.expenses[0].rows[0]).toEqual({ category: 'Packaging', gross: 1200, vat: 200, cost: 1000 })
    expect(parts.sections.vat).toHaveLength(1)
    expect(builderParts(input({ vatRate: null })).sections.vat).toEqual([])
  })
})

describe('composeReport', () => {
  const parts = builderParts(input())
  it('follows block order and the chosen KPIs', () => {
    const { doc } = composeReport(config({ blocks: [{ type: 'drivers' }, { type: 'kpis', kpis: ['order_count', 'net_sales'] }, { type: 'expenses' }] }), parts, store)
    expect(doc.sections.map((s) => s.id)).toEqual(['drivers-drivers', 'expenses-expenses'])
    expect(doc.kpis.map((k) => k.label)).toEqual(['Orders', 'Net sales (inc. VAT)'])
    expect(doc.id).toBe('custom')
  })
  it('detailed shows every section of a block; executive only the first, capped', () => {
    const many: BuilderParts = { ...parts, sections: { ...parts.sections, sales_day: [{ ...parts.sections.sales_day[0], id: 'breakdown' }] } }
    const det = composeReport(config({ blocks: [{ type: 'refunds' }, { type: 'sales', bucket: 'day' }] }), many, store).doc
    expect(det.sections.map((s) => s.id)).toEqual(['refunds-types', 'refunds-reasons', 'refunds-audit', 'sales-breakdown'])
    expect(det.sections[3].rows).toHaveLength(31)
    const exec = composeReport(config({ density: 'executive', blocks: [{ type: 'refunds' }, { type: 'sales', bucket: 'day' }] }), many, store).doc
    expect(exec.sections.map((s) => s.id)).toEqual(['refunds-types', 'sales-breakdown'])
    expect(exec.sections[1].rows).toHaveLength(EXECUTIVE_ROWS)
    expect(exec.sections[1].title).toMatch(/first 10 of 31 rows/)
    expect(exec.sections[1].total).toEqual(det.sections[3].total) // totals still cover the whole period
    expect(exec.notes.join(' ')).toMatch(/Detailed breakdown/)
  })
  it('never cuts the P&L statement short', () => {
    const exec = composeReport(config({ density: 'executive', blocks: [{ type: 'pnl' }] }), parts, store).doc
    expect(exec.sections[0].rows).toEqual(parts.sections.pnl[0].rows)
  })
  it('explains a missing VAT box and unsynced fees', () => {
    const noVat = builderParts(input({ vatRate: null }))
    const { doc } = composeReport(config({ blocks: [{ type: 'vat' }, { type: 'stripe' }] }), noVat, store)
    expect(doc.notes.join(' ')).toMatch(/VAT display is off/)
    expect(doc.notes.join(' ')).toMatch(/1 paid order has no Stripe fee/)
    expect(composeReport(config({ blocks: [{ type: 'drivers' }] }), noVat, store).doc.notes).toEqual([])
  })
  it('header toggles hide store details and the VAT number; sign-off carries the note', () => {
    const r = composeReport(config({ showStore: false, showVatNumber: false, subtitle: 'Q4', footerNote: 'Checked', blocks: [{ type: 'pnl' }, { type: 'signoff' }] }), parts, store)
    expect(r.store).toEqual({ ...store, address: null, phone: null, vatNumber: null })
    expect(r.doc).toMatchObject({ subtitle: 'Q4', signoff: 'Checked' })
    expect(composeReport(config(), parts, store).doc.signoff).toBeUndefined()
  })
})
