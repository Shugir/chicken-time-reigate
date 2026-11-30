// What is inside a deal, as the drawer lists it under the deal price.
//
// A deal is one cart line, but its units each carry their own choices. Grouping
// identical units lets the customer read "Chicken Meal × 7" and then see the single
// customised one as its own row with its own red/green chips — the same language a
// standalone item uses. Any unit the kitchen could tell apart stays on its own row.

import type { DealUnit } from './deal-lines'
import type { MenuItem } from '@/lib/menu-items'

export interface DealContentRow {
  /** Stable React key: item id plus the customisation signature. */
  key: string
  name: string
  quantity: number
  /** Bare ingredients the customer took out, for red "NO …" chips. */
  removals: string[]
  /** Anything else they asked for — additions and paid extras, for green "+ …" chips. */
  additions: string[]
  notes: string | null
}

export interface DealContentsOptions {
  /** How many of this deal are in the cart; every row is multiplied by it. */
  boxes?: number
}

/** Additions and extras read the same on screen: a "+" chip with what it is. */
export function formatRouterOption(name: string): string {
  return name.trim()
}

/** Everything that makes two units different to a cook. */
function unitSignature(unit: DealUnit): string {
  return JSON.stringify([
    (unit.selection.spicy_level ?? '').trim(),
    [...new Set((unit.selection.removals ?? []).map((r) => r.trim()))].sort(),
    [...new Set((unit.selection.additions ?? []).map((a) => a.trim()))].sort(),
    (unit.selection.extras ?? []).map((e) => formatRouterOption(e.name)).sort(),
    (unit.selection.notes ?? '').trim(),
  ])
}

export function dealContents(
  units: DealUnit[],
  items: Pick<MenuItem, 'id' | 'name'>[],
  boxes = 1,
): DealContentRow[] {
  const mult = Math.max(1, Math.floor(boxes))
  const rows = new Map<string, DealContentRow>()

  for (const unit of units) {
    const signature = unitSignature(unit)
    const key = `${unit.item_id}|${signature}`
    const found = rows.get(key)
    if (found) {
      found.quantity += mult
      continue
    }
    const additions = [
      ...[...new Set((unit.selection.additions ?? []).map((a) => a.trim()).filter(Boolean))],
      ...(unit.selection.extras ?? []).map((e) => formatRouterOption(e.name)).filter(Boolean),
    ]
    rows.set(key, {
      key,
      name: items.find((i) => i.id === unit.item_id)?.name ?? unit.slot,
      quantity: mult,
      removals: [...new Set((unit.selection.removals ?? []).map((r) => r.trim()).filter(Boolean))],
      additions,
      notes: unit.selection.notes?.trim() || null,
    })
  }

  return [...rows.values()]
}
