import { NextRequest, NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { matchDeals, pinnedCartDiscount, type MenuItemLite } from '@/lib/deal-engine'
import { loadLiveDeals } from '@/lib/checkout/price-basket'
import { unavailableDeals } from '@/lib/checkout/deal-box'
import { dbToMenuItem, type DbMenuItem } from '@/lib/menu-items'
import { boostMenuRow } from '@/lib/pricing/price-booster'
import { loadActiveBooster } from '@/lib/pricing/price-booster-server'

export const dynamic = 'force-dynamic'

interface PinnedLine {
  /** Every unit the cart line expanded into. */
  item_ids: string[]
  /** What the customer agreed to pay for the line. */
  price: number
}

export async function POST(request: NextRequest) {
  const { items, pins, match_loose, deals } = (await request.json()) as {
    items: { menu_item_id?: string; quantity: number }[]
    pins?: PinnedLine[]
    /** Set for a cart with no deal lines: also find the deals its loose items complete. */
    match_loose?: boolean
    /** The deals in the basket, to hear before paying that one has gone. */
    deals?: { deal_id: string; name: string }[]
  }
  if (!Array.isArray(items) || items.length === 0) {
    return NextResponse.json({ applied: [], totalDiscount: 0 })
  }

  const itemIds = items.map((i) => i.menu_item_id).filter((id): id is string => Boolean(id))
  const [{ data: rawItems }, booster] = await Promise.all([
    supabaseAdmin.from('menu_items').select('*').in('id', itemIds),
    loadActiveBooster(),
  ])
  const now = new Date()
  const menuItems = (rawItems ?? []).map((m) => boostMenuRow(m, booster, now))

  const menuItemsById = new Map<string, MenuItemLite>(
    menuItems.map((m) => [m.id, { id: m.id, price: Number(m.price), category: m.category, is_available: m.is_available }]),
  )

  const menu = (menuItems as DbMenuItem[]).map(dbToMenuItem)
  const boxes = Array.isArray(pins) ? pins : []

  // Loose items that complete a live deal earn it at /api/checkout, so the page is told which
  // deal and how much, from the same deals and the same matcher.
  if (match_loose === true && boxes.length === 0) {
    return NextResponse.json({ ...matchDeals(items, await loadLiveDeals(booster, now), menuItemsById), menu })
  }

  // The same check that refuses the order at /api/checkout.
  let problem = null
  if (Array.isArray(deals) && deals.length > 0) {
    const live = new Set((await loadLiveDeals(booster, now)).map((d) => d.id))
    problem = unavailableDeals(deals.filter(Boolean), (id) => live.has(id))
  }

  // A cart that names what each deal line costs is priced from those lines alone.
  return NextResponse.json({ applied: [], totalDiscount: pinnedCartDiscount(items, boxes, menuItemsById), menu, problem })
}
