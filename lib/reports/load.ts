// Loads what the report engine needs for a London date range. Server only.

import { supabaseAdmin } from '@/lib/supabase-admin'
import { getMarketingSettings, getStoreBasics, resolveBusinessIdentity } from '@/lib/marketing-settings-server'
import { vatDisplay } from '@/lib/vat'
import { loadLoyaltyRates } from '@/lib/loyalty/rates-server'
import type { FreeCounts } from '@/lib/order-modifiers'
import type { ReportExpense, ReportInput, ReportLoyalty, ReportOrder, ReportRefund } from './engine'
import type { ReportId, StoreHeader } from './doc'
import { londonDayStartIso, nextYmd, type Bucket, type DateRange } from './periods'

const PAGE = 1000 // PostgREST max_rows
// ponytail: hard cap so one request cannot pull an unbounded table; ~a few years of a busy takeaway.
export const MAX_ROWS = 100_000

type Page<T> = (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>

/** Reads every page of a query (PostgREST returns at most 1000 rows per request). */
export async function fetchAll<T>(page: Page<T>): Promise<T[]> {
  const rows: T[] = []
  for (let from = 0; from < MAX_ROWS; from += PAGE) {
    const { data, error } = await page(from, from + PAGE - 1)
    if (error) throw new Error(error.message)
    rows.push(...(data ?? []))
    if (!data || data.length < PAGE) return rows
  }
  throw new Error('Too much data for one report. Pick a shorter date range.')
}

const ITEMS = 'order_items ( quantity, unit_price, item_name, menu_item_id, deal_id, deal_instance, deal_unit_price, extras )'
const VOUCHERS = `voucher_redemptions ( state, discount_pence, vouchers (
  voucher_campaigns!vouchers_campaign_id_fkey ( name, offer_type ),
  voucher_batches ( issuance_mode, voucher_booklets ( title ) ) ) )`
const ORDER_COLS = `id, short_ref, created_at, updated_at, accepted_at, status, order_type, total_amount, delivery_fee,
  stripe_payment_intent_id, stripe_fee_pence, refunded_amount, driver_id, refused_by_driver_id, delivery_status, applied_deals,
  discount_applied, points_redeemed`

/** Reports that need the item lines and vouchers (the rest only need order totals). */
const NEEDS_ITEMS: ReportId[] = ['day_end', 'sales', 'pnl', 'refunds', 'deals', 'vouchers', 'loyalty', 'drivers']
/** The Report Builder loads as 'sales', so that includes everything any block needs. */
const NEEDS_MENU: ReportId[] = ['sales', 'deals']
const NEEDS_LOYALTY: ReportId[] = ['sales', 'loyalty']

type MenuRow = { id: string; name: string; category: string | null; modifier_free_counts: FreeCounts | null }

async function loadLoyalty(start: string, end: string): Promise<ReportLoyalty> {
  const [transactions, balances, rates] = await Promise.all([
    fetchAll<ReportLoyalty['transactions'][number]>((a, b) => supabaseAdmin.from('loyalty_transactions').select('points, type, order_id')
      .gte('created_at', start).lt('created_at', end).order('created_at').order('id').range(a, b)),
    fetchAll<{ loyalty_points: number }>((a, b) => supabaseAdmin.from('profiles').select('loyalty_points').gt('loyalty_points', 0).order('id').range(a, b)),
    loadLoyaltyRates(),
  ])
  return {
    transactions, accounts: balances.length, outstandingPoints: balances.reduce((s, p) => s + p.loyalty_points, 0),
    pointsPerPound: rates?.points_per_pound_spent ?? null,
  }
}

export async function loadReportInput(report: ReportId, range: DateRange, bucket: Bucket): Promise<{ input: ReportInput; store: StoreHeader }> {
  const start = londonDayStartIso(range.from)
  const end = londonDayStartIso(nextYmd(range.to))
  const select = NEEDS_ITEMS.includes(report) ? `${ORDER_COLS}, ${ITEMS}, ${VOUCHERS}` : ORDER_COLS

  const [orders, refunds, expenses, drivers, deals, menu, categories, loyalty, basics, marketing] = await Promise.all([
    // Abandoned checkouts are never orders; everything else is classified by the engine.
    fetchAll<ReportOrder>((a, b) => supabaseAdmin.from('orders').select(select).neq('status', 'pending')
      .gte('created_at', start).lt('created_at', end).order('created_at').order('id').range(a, b) as unknown as ReturnType<Page<ReportOrder>>),
    fetchAll<ReportRefund>((a, b) => supabaseAdmin.from('refunds')
      .select('id, created_at, amount_pence, refund_type, reason, issued_by_email, stripe_refund_id, orders ( short_ref, customer_name, created_at )')
      .eq('status', 'succeeded').gte('created_at', start).lt('created_at', end).order('created_at').order('id').range(a, b) as unknown as ReturnType<Page<ReportRefund>>),
    fetchAll<ReportExpense>((a, b) => supabaseAdmin.from('expenses').select('expense_date, category, amount_pence, vat_pence')
      .gte('expense_date', range.from).lte('expense_date', range.to).order('expense_date').order('id').range(a, b)),
    supabaseAdmin.from('drivers').select('id, name'),
    supabaseAdmin.from('deals').select('id, name'),
    NEEDS_MENU.includes(report) ? fetchAll<MenuRow>((a, b) => supabaseAdmin.from('menu_items').select('id, name, category, modifier_free_counts').order('id').range(a, b)) : [],
    NEEDS_MENU.includes(report) ? supabaseAdmin.from('categories').select('slug, name') : { data: [] },
    NEEDS_LOYALTY.includes(report) ? loadLoyalty(start, end) : undefined,
    getStoreBasics(),
    getMarketingSettings(),
  ])

  const vat = vatDisplay(basics)
  const identity = resolveBusinessIdentity(marketing, basics)
  const map = <T extends { id: string }>(rows: T[] | null, key: keyof T) =>
    Object.fromEntries((rows ?? []).map((r) => [r.id, String(r[key] ?? '')]).filter(([, v]) => v))

  const categoryName = new Map((categories.data as { slug: string; name: string }[] | null ?? []).map((c) => [c.slug, c.name]))
  const nameOf = (slug: string | null) => (slug ? categoryName.get(slug) ?? slug : null)

  return {
    input: {
      range, bucket, vatRate: vat?.rate ?? null, orders, refunds, expenses,
      driverNames: map(drivers.data as { id: string; name: string }[] | null, 'name'),
      dealNames: map(deals.data as { id: string; name: string }[] | null, 'name'),
      itemCategories: map(menu.map((m) => ({ id: m.id, category: nameOf(m.category) })), 'category'),
      menuByName: Object.fromEntries(menu.map((m) => [m.name.trim().toLowerCase(), { category: nameOf(m.category), free: m.modifier_free_counts }])),
      loyalty,
    },
    store: {
      name: marketing.legal_name?.trim() || 'New Chicken Time',
      address: identity.address?.trim() || null,
      phone: identity.phone?.trim() || null,
      vatNumber: vat?.number ?? null,
      vatRate: vat?.rate ?? null,
    },
  }
}
