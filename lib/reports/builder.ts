// Report Builder: a saved layout of blocks over the same accounting engine as the Reports Hub.
// Pure. The server turns a period's data into BuilderParts; the client composes them into a
// ReportDoc from the layout, so the live preview never refetches when only the layout changes.

import type { Kpi, ReportDoc, Section, StoreHeader } from './doc'
import {
  STRIPE_DASHBOARD_NOTE, dealStats, discountSection, driverSection, driverStats, loyaltyReport, pointsLiability, upgradeSection, upgradeStats, voucherReport, earlierRefundNote, itemSections, pnlStatement, profitAndLoss, refundsReport, salesByBucket, salesSection,
  stripeReport, dealsReport, vatBox, type ReportInput,
} from './engine'
import { categoryLabel } from './expenses'
import { HUB_PRESETS, defaultHubPeriod, isYmd, type HubPeriod, type HubPreset } from './periods'

// ---- Layout -----------------------------------------------------------------------

export const BLOCK_TYPES = ['kpis', 'sales', 'vat', 'expenses', 'pnl', 'stripe', 'refunds', 'deals', 'discounts', 'upgrades', 'vouchers', 'loyalty', 'drivers', 'top_products', 'signoff'] as const
export type BlockType = (typeof BLOCK_TYPES)[number]

export const BLOCK_LABELS: Record<BlockType, string> = {
  kpis: 'Executive KPI strip',
  sales: 'Sales breakdown',
  vat: 'HMRC VAT summary',
  expenses: 'Expenses by category',
  pnl: 'Profit & loss statement',
  stripe: 'Payment gateway & Stripe charges',
  refunds: 'Refunds audit',
  deals: 'Offers & deals performance',
  discounts: 'Discounts by source',
  upgrades: 'Paid extras & upgrades',
  vouchers: 'Vouchers & booklets',
  loyalty: 'Loyalty points & rewards',
  drivers: 'Drivers performance',
  top_products: 'Top selling products',
  signoff: 'Notes & sign-off box',
}

export const KPI_KEYS = [
  'gross_sales', 'net_sales', 'refunds', 'stripe_fees', 'expenses', 'net_profit', 'vat_collected', 'order_count',
  'deliveries', 'delivery_fees', 'refused', 'failed',
  'discounts', 'voucher_discounts', 'vouchers_redeemed', 'reward_discounts', 'deal_revenue', 'deal_savings', 'upgrade_revenue',
  'points_awarded', 'points_liability',
] as const
export type KpiKey = (typeof KPI_KEYS)[number]
export const KPI_LABELS: Record<KpiKey, string> = {
  gross_sales: 'Gross sales (inc. VAT)', net_sales: 'Net sales (inc. VAT)', refunds: 'Refunds', stripe_fees: 'Stripe fees', expenses: 'Expenses',
  net_profit: 'Net profit', vat_collected: 'VAT collected (net)', order_count: 'Orders', deliveries: 'Deliveries completed',
  delivery_fees: 'Delivery fees', refused: 'Driver refusals', failed: 'Failed/returned',
  discounts: 'All discounts', voucher_discounts: 'Voucher discounts', vouchers_redeemed: 'Vouchers redeemed', reward_discounts: 'Loyalty reward discounts',
  deal_revenue: 'Net deal revenue', deal_savings: 'Deal savings', upgrade_revenue: 'Paid upgrades (in sales)',
  points_awarded: 'Points awarded (net)', points_liability: 'Points liability (today)',
}
export const DEFAULT_KPIS: KpiKey[] = ['gross_sales', 'net_sales', 'refunds', 'stripe_fees', 'expenses', 'net_profit']

export const SALES_BUCKETS = ['day', 'week', 'month'] as const
export type SalesBucket = (typeof SALES_BUCKETS)[number]

export interface BuilderBlock { type: BlockType; kpis?: KpiKey[]; bucket?: SalesBucket }
export type Orientation = 'portrait' | 'landscape'
export type Density = 'executive' | 'detailed'
/** The saved period: the preset, plus whichever dates it uses. Missing dates mean "current". */
export type PeriodPick = { preset: HubPreset } & Partial<Pick<HubPeriod, 'day' | 'from' | 'to' | 'year' | 'taxYear'>>

export interface BuilderConfig {
  version: 1
  title: string
  subtitle: string
  showStore: boolean
  showVatNumber: boolean
  orientation: Orientation
  density: Density
  period: PeriodPick
  blocks: BuilderBlock[]
  footerNote: string
}

export const LIMITS = { title: 120, subtitle: 200, footerNote: 1000, name: 80, description: 300 } as const
/** Executive density: each table shows at most this many rows (its total still covers all). */
export const EXECUTIVE_ROWS = 10

// ---- Validation (every write, and every config read back from the database) --------

type Result<T> = { ok: true; value: T } | { ok: false; error: string }
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '')
const isYear = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 2000 && (v as number) <= 2100

function parseBlock(v: unknown): Result<BuilderBlock> {
  if (!isObj(v) || !(BLOCK_TYPES as readonly unknown[]).includes(v.type)) return { ok: false, error: 'Unknown report block.' }
  const type = v.type as BlockType
  if (type === 'kpis') {
    const raw = v.kpis === undefined ? DEFAULT_KPIS : v.kpis
    if (!Array.isArray(raw) || raw.length === 0 || raw.some((k) => !(KPI_KEYS as readonly unknown[]).includes(k)) || new Set(raw).size !== raw.length) {
      return { ok: false, error: 'Pick at least one KPI, each once.' }
    }
    return { ok: true, value: { type, kpis: raw as KpiKey[] } }
  }
  if (type === 'sales') {
    const bucket = v.bucket === undefined ? 'day' : v.bucket
    if (!(SALES_BUCKETS as readonly unknown[]).includes(bucket)) return { ok: false, error: 'Sales breakdown is by day, week or month.' }
    return { ok: true, value: { type, bucket: bucket as SalesBucket } }
  }
  return { ok: true, value: { type } }
}

function parsePeriod(v: unknown): Result<PeriodPick> {
  if (!isObj(v) || !(HUB_PRESETS as readonly unknown[]).includes(v.preset)) return { ok: false, error: 'Pick a report period.' }
  const p: PeriodPick = { preset: v.preset as HubPreset }
  for (const k of ['day', 'from', 'to'] as const) {
    if (v[k] === undefined || v[k] === '') continue
    if (!isYmd(v[k])) return { ok: false, error: 'Period dates must be YYYY-MM-DD.' }
    p[k] = v[k]
  }
  for (const k of ['year', 'taxYear'] as const) {
    if (v[k] === undefined) continue
    if (!isYear(v[k])) return { ok: false, error: 'Pick a year between 2000 and 2100.' }
    p[k] = v[k]
  }
  if (p.preset === 'custom' && (!p.from || !p.to || p.from > p.to)) return { ok: false, error: 'A custom period needs a start date on or before its end date.' }
  return { ok: true, value: p }
}

export function parseConfig(v: unknown): Result<BuilderConfig> {
  if (!isObj(v)) return { ok: false, error: 'Missing report layout.' }
  const title = str(v.title)
  if (!title || title.length > LIMITS.title) return { ok: false, error: `Give the report a title (up to ${LIMITS.title} characters).` }
  const subtitle = str(v.subtitle)
  if (subtitle.length > LIMITS.subtitle) return { ok: false, error: `Subtitle is up to ${LIMITS.subtitle} characters.` }
  const footerNote = str(v.footerNote)
  if (footerNote.length > LIMITS.footerNote) return { ok: false, error: `Sign-off note is up to ${LIMITS.footerNote} characters.` }
  const orientation = v.orientation ?? 'portrait'
  if (orientation !== 'portrait' && orientation !== 'landscape') return { ok: false, error: 'Orientation is portrait or landscape.' }
  const density = v.density ?? 'detailed'
  if (density !== 'executive' && density !== 'detailed') return { ok: false, error: 'Density is executive or detailed.' }
  const period = parsePeriod(v.period)
  if (!period.ok) return period
  if (!Array.isArray(v.blocks) || v.blocks.length === 0) return { ok: false, error: 'Add at least one block.' }
  const blocks: BuilderBlock[] = []
  for (const raw of v.blocks) {
    const b = parseBlock(raw)
    if (!b.ok) return b
    if (blocks.some((x) => x.type === b.value.type)) return { ok: false, error: `${BLOCK_LABELS[b.value.type]} is in the report twice.` }
    blocks.push(b.value)
  }
  return {
    ok: true,
    value: {
      version: 1, title, subtitle, footerNote, orientation, density, period: period.value, blocks,
      showStore: v.showStore !== false, showVatNumber: v.showVatNumber !== false,
    },
  }
}

export const TEMPLATE_COLS = 'id, name, description, config_json, created_by, created_at, updated_at'

export interface TemplateInput { name: string; description: string | null; config: BuilderConfig }

export function parseTemplate(v: unknown): Result<TemplateInput> {
  if (!isObj(v)) return { ok: false, error: 'Missing template.' }
  const name = str(v.name)
  if (!name || name.length > LIMITS.name) return { ok: false, error: `Name the template (up to ${LIMITS.name} characters).` }
  const description = str(v.description)
  if (description.length > LIMITS.description) return { ok: false, error: `Description is up to ${LIMITS.description} characters.` }
  const config = parseConfig(v.config)
  if (!config.ok) return config
  return { ok: true, value: { name, description: description || null, config: config.value } }
}

// ---- Block list editing -------------------------------------------------------------

export const defaultBlock = (type: BlockType): BuilderBlock =>
  type === 'kpis' ? { type, kpis: [...DEFAULT_KPIS] } : type === 'sales' ? { type, bucket: 'day' } : { type }

export const availableBlocks = (blocks: BuilderBlock[]) => BLOCK_TYPES.filter((t) => !blocks.some((b) => b.type === t))
export const addBlock = (blocks: BuilderBlock[], type: BlockType) => (blocks.some((b) => b.type === type) ? blocks : [...blocks, defaultBlock(type)])
export const removeBlock = (blocks: BuilderBlock[], index: number) => blocks.filter((_, i) => i !== index)

/** Moves one block up (-1) or down (+1); out-of-range moves leave the list as it is. */
export function moveBlock(blocks: BuilderBlock[], index: number, dir: -1 | 1): BuilderBlock[] {
  const to = index + dir
  if (index < 0 || index >= blocks.length || to < 0 || to >= blocks.length) return blocks
  const next = [...blocks]
  ;[next[index], next[to]] = [next[to], next[index]]
  return next
}

/** The period control state for a saved period, filling unsaved dates with "current". */
export const periodFromPick = (pick: PeriodPick, now: Date): HubPeriod => ({ ...defaultHubPeriod(now), ...pick })
export const pickFromPeriod = (p: HubPeriod): PeriodPick =>
  p.preset === 'custom' ? { preset: p.preset, from: p.from, to: p.to } : p.preset === 'day' ? { preset: p.preset, day: p.day }
    : p.preset === 'annual' ? { preset: p.preset, year: p.year } : p.preset === 'tax_year' ? { preset: p.preset, taxYear: p.taxYear } : { preset: p.preset }

// ---- Print -------------------------------------------------------------------------

/** Class for the A4 sheet: landscape switches to the `a4l` named page (globals.css). */
export const pageClass = (o: Orientation) => (o === 'landscape' ? 'report-a4 report-a4-landscape' : 'report-a4')
export const PAPER_WIDTH: Record<Orientation, string> = { portrait: '210mm', landscape: '297mm' }

// ---- Data -------------------------------------------------------------------------

/** Every block's content for one period (sections[key][0] is the executive section). */
export interface BuilderParts {
  vatRegistered: boolean
  missingFees: number
  /** Refunds in the period for orders placed before it (optional: older saved payloads). */
  earlierRefundNote?: string[]
  kpis: Record<KpiKey, Kpi>
  sections: Record<string, Section[]>
}

function expensesSection(p: ReturnType<typeof profitAndLoss>, vat: boolean): Section {
  const money = (key: string, label: string) => ({ key, label, kind: 'money' as const })
  return {
    id: 'expenses', title: 'Expenses by category',
    columns: [{ key: 'category', label: 'Category', kind: 'text' }, money('gross', 'Amount paid'), ...(vat ? [money('vat', 'Reclaimable VAT'), money('cost', 'Net cost')] : [])],
    rows: p.expensesByCategory.map((c) => ({ category: categoryLabel(c.category), gross: c.gross, vat: c.inputVat, cost: c.cost })),
    total: {
      category: 'Total', gross: p.expensesByCategory.reduce((s, c) => s + c.gross, 0), vat: p.inputVat, cost: p.expensesTotal,
    },
    empty: 'No expenses logged in this period.',
  }
}

export function builderParts(input: ReportInput): BuilderParts {
  const vat = input.vatRate !== null
  const p = profitAndLoss(input)
  const t = p.sales
  const drivers = driverStats(input)
  const sum = (k: 'completed' | 'refused' | 'failed') => drivers.reduce((s, d) => s + d[k], 0)
  const k = (key: KpiKey, value: number | string, kind: Kpi['kind'] = 'money', strong = false): Kpi => ({ label: KPI_LABELS[key], value, kind, ...(strong ? { strong } : {}) })
  const sales = (bucket: SalesBucket) => [salesSection(salesByBucket({ ...input, bucket }), vat, t, `Sales by ${bucket}`)]
  const [top, categories] = itemSections(input)
  const deals = dealStats(input).deals
  const vouchers = voucherReport(input)
  const loyalty = loyaltyReport(input)
  return {
    vatRegistered: vat,
    missingFees: p.missingFees,
    earlierRefundNote: earlierRefundNote(input),
    kpis: {
      gross_sales: k('gross_sales', t.takings), net_sales: k('net_sales', t.netSales, 'money', true), refunds: k('refunds', -t.refunds),
      stripe_fees: k('stripe_fees', -p.stripeFees), expenses: k('expenses', -p.expensesTotal), net_profit: k('net_profit', p.profit, 'money', true),
      vat_collected: k('vat_collected', t.netVat), order_count: k('order_count', t.orders, 'int'), deliveries: k('deliveries', sum('completed'), 'int'),
      delivery_fees: k('delivery_fees', t.deliveryFees), refused: k('refused', sum('refused'), 'int'), failed: k('failed', sum('failed'), 'int'),
      discounts: k('discounts', -t.discounts), voucher_discounts: k('voucher_discounts', -t.discountsBy.vouchers),
      vouchers_redeemed: k('vouchers_redeemed', vouchers.kpis[0].value, 'int'), reward_discounts: k('reward_discounts', -t.discountsBy.rewards),
      deal_revenue: k('deal_revenue', deals.reduce((s, d) => s + d.net, 0)), deal_savings: k('deal_savings', deals.reduce((s, d) => s + d.net - d.gross, 0)),
      upgrade_revenue: k('upgrade_revenue', upgradeStats(input).total),
      points_awarded: k('points_awarded', loyalty.kpis[0].value, 'int'), points_liability: k('points_liability', pointsLiability(input.loyalty) ?? '—'),
    },
    sections: {
      sales_day: sales('day'), sales_week: sales('week'), sales_month: sales('month'),
      vat: vat ? [vatBox(p)] : [],
      expenses: [expensesSection(p, vat)],
      pnl: [pnlStatement(p, vat, input.vatRate)],
      stripe: stripeReport(input).sections,
      refunds: refundsReport(input).sections,
      deals: dealsReport(input).sections.filter((s) => s.id !== 'upgrades'),
      discounts: [discountSection(t)],
      upgrades: [upgradeSection(input)],
      vouchers: vouchers.sections,
      loyalty: loyalty.sections,
      drivers: [driverSection(input)],
      top_products: [top, categories],
    },
  }
}

// ---- Composition ----------------------------------------------------------------------

const FEE_BLOCKS: BlockType[] = ['stripe', 'pnl']
const UNCAPPED = new Set(['statement', 'vat']) // statements read top to bottom; never cut them short

function cap(s: Section, n: number): Section {
  if (UNCAPPED.has(s.id) || s.rows.length <= n) return s
  return { ...s, title: `${s.title} (first ${n} of ${s.rows.length} rows)`, rows: s.rows.slice(0, n) }
}

/** The report a layout produces from a period's parts, and the header it prints under. */
export function composeReport(config: BuilderConfig, parts: BuilderParts, store: StoreHeader): { doc: ReportDoc; store: StoreHeader } {
  const sections: Section[] = []
  const moneyBlocks = config.blocks.some((b) => ['kpis', 'sales', 'pnl', 'refunds'].includes(b.type))
  const notes: string[] = moneyBlocks ? [...(parts.earlierRefundNote ?? []), STRIPE_DASHBOARD_NOTE] : []
  let kpis: Kpi[] = []
  let usesFees = false
  for (const b of config.blocks) {
    if (b.type === 'signoff') continue
    if (b.type === 'kpis') {
      kpis = (b.kpis ?? DEFAULT_KPIS).map((key) => parts.kpis[key])
      usesFees ||= (b.kpis ?? DEFAULT_KPIS).some((key) => key === 'stripe_fees' || key === 'net_profit')
      continue
    }
    usesFees ||= FEE_BLOCKS.includes(b.type)
    const list = parts.sections[b.type === 'sales' ? `sales_${b.bucket ?? 'day'}` : b.type] ?? []
    if (b.type === 'vat' && list.length === 0) notes.push('HMRC VAT summary left out: VAT display is off in Store Settings.')
    const chosen = config.density === 'executive' ? list.slice(0, 1).map((s) => cap(s, EXECUTIVE_ROWS)) : list
    sections.push(...chosen.map((s) => ({ ...s, id: `${b.type}-${s.id}` })))
  }
  if (usesFees && parts.missingFees) {
    notes.push(`${parts.missingFees} paid order${parts.missingFees === 1 ? ' has' : 's have'} no Stripe fee synced yet; fee totals exclude them.`)
  }
  if (config.density === 'executive' && sections.some((s) => s.title.includes(' rows)'))) notes.push('Executive summary: long tables are cut short. Choose Detailed breakdown for every row.')
  return {
    doc: {
      id: 'custom', title: config.title, ...(config.subtitle ? { subtitle: config.subtitle } : {}), kpis, sections, notes,
      missingFees: parts.missingFees, ...(config.blocks.some((b) => b.type === 'signoff') ? { signoff: config.footerNote } : {}),
    },
    store: {
      ...store,
      address: config.showStore ? store.address : null,
      phone: config.showStore ? store.phone : null,
      vatNumber: config.showVatNumber ? store.vatNumber : null,
    },
  }
}

// ---- Starter presets (offered in the UI; nothing seeded) ---------------------------------

const base = (p: Partial<BuilderConfig> & Pick<BuilderConfig, 'title' | 'blocks' | 'period'>): BuilderConfig => ({
  version: 1, subtitle: '', showStore: true, showVatNumber: true, orientation: 'portrait', density: 'detailed', footerNote: '', ...p,
})

export const STARTER_PRESETS: { id: string; name: string; description: string; config: BuilderConfig }[] = [
  {
    id: 'hmrc_vat', name: 'HMRC Monthly / Quarterly VAT Pack', description: 'KPIs, sales & VAT breakdown, expenses, refunds and a sign-off box.',
    config: base({
      title: 'HMRC VAT Pack', subtitle: 'Sales, output VAT, reclaimable input VAT and refunds for the VAT return',
      orientation: 'landscape', period: { preset: 'monthly' },
      blocks: [
        { type: 'kpis', kpis: ['gross_sales', 'net_sales', 'refunds', 'vat_collected', 'expenses', 'order_count'] },
        { type: 'sales', bucket: 'month' }, { type: 'vat' }, { type: 'expenses' }, { type: 'refunds' }, { type: 'signoff' },
      ],
      footerNote: 'Figures reconciled against Stripe payouts and bank statements.',
    }),
  },
  {
    id: 'weekly_owner', name: 'Weekly Owner Review', description: 'KPIs, profit & loss, Stripe charges, offers and top products.',
    config: base({
      title: 'Weekly Owner Review', subtitle: 'Week by week', density: 'executive', period: { preset: 'weekly' },
      blocks: [
        { type: 'kpis', kpis: ['net_sales', 'stripe_fees', 'expenses', 'net_profit', 'order_count'] },
        { type: 'pnl' }, { type: 'stripe' }, { type: 'deals' }, { type: 'top_products' },
      ],
    }),
  },
  {
    id: 'driver_ops', name: 'Driver & Delivery Operations Pack', description: 'Delivery KPIs, per-driver performance, refusals, failures and delivery fees.',
    config: base({
      title: 'Driver & Delivery Operations', orientation: 'landscape', period: { preset: 'daily' },
      blocks: [
        { type: 'kpis', kpis: ['deliveries', 'delivery_fees', 'refused', 'failed', 'order_count'] },
        { type: 'drivers' }, { type: 'sales', bucket: 'day' },
      ],
    }),
  },
]
