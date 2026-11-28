// Rebuilds a past order into cart lines. Pure, so "which items survived" is
// testable. Lines are repriced at today's menu via repriceLine: checkout rejects
// stale prices, so carrying the old one over would fail at payment.

import { repriceLine, type PricingMenuRow } from './checkout-pricing'

/**
 * A menu row as GET /api/menu-items returns it: PricingMenuRow plus the
 * availability flag, which is not part of checkout pricing.
 */
export type ReorderMenuRow = PricingMenuRow & { is_available?: boolean }

export interface ReorderItem {
  menu_item_id?: string | null
  item_name: string
  quantity: number
  unit_price: number
  extras?: { name: string; price: number; qty?: number }[] | null
  removals: string[] | null
  spicy_level?: string | null
  additions?: string[] | null
  notes: string | null
}

export interface ReorderLine {
  menu_item_id: string
  quantity: number
  extras: { name: string; price: number; qty?: number; category?: string }[]
  removals: string[]
  additions: string[]
  spicy_level?: string
  notes?: string
}

export interface ReorderResult {
  lines: ReorderLine[]
  dropped: string[]
  allUnavailable: boolean
}

export function buildReorderLines(
  items: ReorderItem[],
  menu: ReorderMenuRow[],
): ReorderResult {
  const rows = new Map(
    menu.filter((row) => row.is_available !== false).map((row) => [row.id, row]),
  )

  const lines: ReorderLine[] = []
  const dropped: string[] = []

  for (const item of items) {
    const row = item.menu_item_id ? rows.get(item.menu_item_id) : undefined
    if (!row) {
      dropped.push(item.item_name)
      continue
    }
    const repriced = repriceLine(
      { quantity: item.quantity, extras: item.extras ?? [], spicy_level: item.spicy_level },
      row,
    )
    lines.push({
      menu_item_id: row.id,
      quantity: repriced.quantity,
      extras: repriced.extras,
      removals: item.removals ?? [],
      additions: item.additions ?? [],
      ...(repriced.spicy_level ? { spicy_level: repriced.spicy_level } : {}),
      ...(item.notes?.trim() ? { notes: item.notes.trim() } : {}),
    })
  }

  return { lines, dropped, allUnavailable: lines.length === 0 }
}
