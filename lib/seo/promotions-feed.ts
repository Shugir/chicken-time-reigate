/**
 * Google Merchant Center promotions feed: the deals checkout already takes money off for
 * when their menu items are added to a basket. Pure: the server loader gathers the rows.
 *
 * Google refuses a discount that is already in the advertised price, so a deal is promoted on
 * its menu items (at menu price), never on the deal's own fixed-price box.
 */
import { matchDeals, type BundleSlot, type MenuItemLite } from '@/lib/deal-engine'
import type { DealCard, SectionNode } from '@/lib/deal-storefront'
import { escapeXml, plainText, type FeedSource } from './merchant-feed'

/** Google's limits: title length, and the smallest discount it accepts (5%, or £4 if lower). */
const MAX_TITLE = 60
const MIN_PERCENT = 5
const MIN_POUNDS = 4

const DAY = 86_400_000
/** Google allows 183 days at most. Fixed blocks keep the dates the same on every fetch. */
const BLOCK_DAYS = 180
const BLOCK_EPOCH = Date.UTC(2026, 11, 1)

export interface Promotion {
  id:      string
  dealId:  string
  title:   string
  /** Pounds off at checkout, for the cheapest way to complete the deal. */
  saving:  number
  start:   Date
  end:     Date
  /** Product feed ids of the deal's main item. */
  itemIds: string[]
}

export interface PromotionsInput {
  /** Menu items at storefront prices, as in the product feed. */
  items:      FeedSource[]
  /** Ids that made it into the product feed: a promotion can only point at those. */
  productIds: Set<string>
  sections:   SectionNode[]
  now:        Date
}

const slotsOf = (deal: DealCard) => (deal.config?.groups ?? []) as BundleSlot[]

/** Two of "3x BBQ Wings" reads "6 BBQ Wings". */
function countedName(name: string, qty: number): string {
  const pack = /^(\d+)\s*x\s+(.+)$/i.exec(name)
  const count = qty * (pack ? Number(pack[1]) : 1)
  const what = pack ? pack[2] : name
  if (count === 1) return what
  return /^\d/.test(what) ? `${count} x ${what}` : `${count} ${what}`
}

function toPromotion(deal: DealCard, input: PromotionsInput, menu: Map<string, FeedSource>): Promotion | null {
  // Checkout only discounts bundles. A slot filled by category has no fixed item list to promote.
  const slots = slotsOf(deal).filter((s) => s.min_qty > 0)
  if (deal.type !== 'bundle' || slots.length === 0 || slots.some((s) => s.category)) return null

  const pools = slots.map((slot) => (slot.item_ids ?? [])
    .flatMap((id) => menu.get(id) ?? [])
    .sort((a, b) => a.price! - b.price!))
  if (pools.some((pool) => pool.length === 0)) return null

  // The saving comes from the checkout engine itself, on the cheapest basket that completes the deal.
  const basket = pools.map((pool, i) => ({ menu_item_id: pool[0].id, quantity: slots[i].min_qty }))
  const byId = new Map<string, MenuItemLite>(pools.map(([i]) =>
    [i.id, { id: i.id, price: i.price!, category: '', is_available: true }]))
  const saving = matchDeals(
    basket, [{ id: deal.id, type: 'bundle', name: deal.name, config: deal.config, is_active: true }], byId,
  ).totalDiscount
  const full = pools.reduce((sum, pool, i) => sum + pool[0].price! * slots[i].min_qty, 0)
  if (saving <= 0 || (saving < MIN_POUNDS && (saving / full) * 100 < MIN_PERCENT)) return null

  // Google wants every item that has to be bought named in the title.
  const parts = slots.map((slot, i) => {
    const name = plainText(pools[i].length === 1 ? pools[i][0].name : slot.label)
    return countedName(name, slot.min_qty)
  })
  const title = `£${saving.toFixed(2)} off ${parts.join(' + ')}`
  if (title.length > MAX_TITLE) return null

  const itemIds = pools[0].map((i) => `item-${i.id}`).filter((id) => input.productIds.has(id))
  if (itemIds.length === 0) return null

  const block = Math.floor((input.now.getTime() - BLOCK_EPOCH) / (BLOCK_DAYS * DAY))
  const blockStart = BLOCK_EPOCH + block * BLOCK_DAYS * DAY
  const from = deal.available_from ? Date.parse(deal.available_from) : blockStart
  const until = deal.available_until ? Date.parse(deal.available_until) : Infinity
  return {
    // An approved id cannot be reused, so a new saving or a new date block is a new promotion.
    id: `deal_${deal.id.replace(/-/g, '')}_${Math.round(saving * 100)}_${block}`,
    dealId: deal.id,
    title,
    saving,
    start: new Date(Math.max(blockStart, from)),
    end: new Date(Math.min(blockStart + BLOCK_DAYS * DAY - 1000, until)),
    itemIds,
  }
}

export function buildPromotions(input: PromotionsInput): Promotion[] {
  const menu = new Map(input.items
    .filter((i) => i.kind === 'item' && i.available && i.price != null && i.price > 0)
    .map((i) => [i.id, i]))
  return input.sections
    .flatMap((s) => s.categories.flatMap((c) => c.deals))
    .flatMap((deal) => toPromotion(deal, input, menu) ?? [])
}

const isoOffset = (d: Date) => d.toISOString().replace(/\.\d{3}Z$/, '+00:00')

export function buildPromotionsXml(siteUrl: string, brand: string, promotions: Promotion[]): string {
  const tag = (name: string, value: string) => `      <g:${name}>${escapeXml(value)}</g:${name}>`
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0">',
    '  <channel>',
    `    <title>${escapeXml(`${brand} promotions`)}</title>`,
    `    <link>${escapeXml(`${siteUrl.replace(/\/+$/, '')}/deals`)}</link>`,
    `    <description>${escapeXml(`Deals from ${brand}, taken off at checkout`)}</description>`,
    ...promotions.map((p) => [
      '    <item>',
      tag('promotion_id', p.id),
      tag('product_applicability', 'specific_products'),
      tag('offer_type', 'no_code'),
      tag('long_title', p.title),
      tag('promotion_effective_dates', `${isoOffset(p.start)}/${isoOffset(p.end)}`),
      tag('redemption_channel', 'online'),
      tag('promotion_destination', 'shopping_ads'),
      tag('promotion_destination', 'free_listings'),
      // The saving needs several different items, which no structured type can describe.
      tag('coupon_value_type', 'no_structured_data'),
      ...p.itemIds.map((id) => tag('item_id', id)),
      '    </item>',
    ].join('\n')),
    '  </channel>',
    '</rss>',
    '',
  ].join('\n')
}
