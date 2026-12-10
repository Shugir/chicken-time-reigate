import { NextRequest, NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { pinnedCartDiscount, type MenuItemLite } from '@/lib/deal-engine'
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
  const { items, pins } = (await request.json()) as { items: { menu_item_id?: string; quantity: number }[]; pins?: PinnedLine[] }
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

  // A cart that names what each deal line costs is priced from those lines alone. Without
  // pins this is the old greedy pass over the flat list, which is what a menu cart wants.
  const discount = pinnedCartDiscount(items, Array.isArray(pins) ? pins : [], menuItemsById)
  const menu = (menuItems as DbMenuItem[]).map(dbToMenuItem)
  return NextResponse.json({ applied: [], totalDiscount: discount, menu })
}
