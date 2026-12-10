// Loads what the report engine needs for a London date range. Server only.

import { supabaseAdmin } from '@/lib/supabase-admin'
import { getMarketingSettings, getStoreBasics, resolveBusinessIdentity } from '@/lib/marketing-settings-server'
import { vatDisplay } from '@/lib/vat'
import type { ReportExpense, ReportInput, ReportOrder, ReportRefund } from './engine'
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

const ITEMS = 'order_items ( quantity, unit_price, item_name, menu_item_id, deal_id, deal_instance, deal_unit_price )'
const ORDER_COLS = `id, short_ref, created_at, updated_at, accepted_at, status, order_type, total_amount, delivery_fee,
  stripe_payment_intent_id, stripe_fee_pence, refunded_amount, driver_id, refused_by_driver_id, delivery_status, applied_deals`

/** Reports that need the item lines (the rest only need order totals). */
const NEEDS_ITEMS: ReportId[] = ['day_end', 'sales', 'pnl', 'refunds', 'deals', 'drivers']

export async function loadReportInput(report: ReportId, range: DateRange, bucket: Bucket): Promise<{ input: ReportInput; store: StoreHeader }> {
  const start = londonDayStartIso(range.from)
  const end = londonDayStartIso(nextYmd(range.to))
  const select = NEEDS_ITEMS.includes(report) ? `${ORDER_COLS}, ${ITEMS}` : ORDER_COLS

  const [orders, refunds, expenses, drivers, deals, menu, basics, marketing] = await Promise.all([
    // Abandoned checkouts are never orders; everything else is classified by the engine.
    fetchAll<ReportOrder>((a, b) => supabaseAdmin.from('orders').select(select).neq('status', 'pending')
      .gte('created_at', start).lt('created_at', end).order('created_at').range(a, b) as unknown as ReturnType<Page<ReportOrder>>),
    fetchAll<ReportRefund>((a, b) => supabaseAdmin.from('refunds')
      .select('id, created_at, amount_pence, refund_type, reason, issued_by_email, stripe_refund_id, orders ( short_ref, customer_name, created_at )')
      .eq('status', 'succeeded').gte('created_at', start).lt('created_at', end).order('created_at').range(a, b) as unknown as ReturnType<Page<ReportRefund>>),
    fetchAll<ReportExpense>((a, b) => supabaseAdmin.from('expenses').select('expense_date, category, amount_pence, vat_pence')
      .gte('expense_date', range.from).lte('expense_date', range.to).order('expense_date').range(a, b)),
    supabaseAdmin.from('drivers').select('id, name'),
    supabaseAdmin.from('deals').select('id, name'),
    report === 'sales' ? supabaseAdmin.from('menu_items').select('id, category') : Promise.resolve({ data: [] as { id: string; category: string | null }[] }),
    getStoreBasics(),
    getMarketingSettings(),
  ])

  const vat = vatDisplay(basics)
  const identity = resolveBusinessIdentity(marketing, basics)
  const map = <T extends { id: string }>(rows: T[] | null, key: keyof T) =>
    Object.fromEntries((rows ?? []).map((r) => [r.id, String(r[key] ?? '')]).filter(([, v]) => v))

  return {
    input: {
      range, bucket, vatRate: vat?.rate ?? null, orders, refunds, expenses,
      driverNames: map(drivers.data as { id: string; name: string }[] | null, 'name'),
      dealNames: map(deals.data as { id: string; name: string }[] | null, 'name'),
      itemCategories: map(menu.data as { id: string; category: string | null }[] | null, 'category'),
    },
    store: {
      name: marketing.legal_name?.trim() || 'Chicken Time',
      address: identity.address?.trim() || null,
      phone: identity.phone?.trim() || null,
      vatNumber: vat?.number ?? null,
      vatRate: vat?.rate ?? null,
    },
  }
}
