// Groups the rows /account reads back into lines a customer can read. The
// grouping rule is deliberately the same one /track uses, so a deal shows six
// "Chicken Meal" on both surfaces instead of six "$1×" rows — one rule, one test.

import { groupOrderItems } from '@/lib/track/group-order-items'
import { formatExtra } from '@/lib/order-modifiers'
import type { OrderItem } from '@/components/account/types'

export interface AccountLine {
  key: string
  name: string
  quantity: number
  unitPrice: number
  total: number
  note: string | null
  /** Modifier labels for the line, in display order: spicy, removals, additions, extras. */
  modifiers: string[]
}

export interface AccountLines {
  lines: AccountLine[]
  /** What the lines would cost at menu price. */
  rowsSum: number
  /**
   * The lines cost more than the customer was charged, so a deal took the
   * difference off. Per-line prices must be hidden when true: they would sum to
   * more than the paid total and read as an overcharge.
   */
  dealPricingApplied: boolean
}

/**
 * A jsonb column can legitimately hold `{}` or a bare string (an old row, a bad
 * import, a fixture). `.map` on that throws and blanks the entire account page,
 * so anything that is not an array is treated as "no modifiers" rather than
 * crashing the render.
 */
function asArray<T>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : []
}

function modifiersOf(item: OrderItem): string[] {
  return [
    ...(item.spicy_level ? [`Spicy: ${item.spicy_level}`] : []),
    ...asArray<string>(item.removals).map((r) => `NO ${r}`),
    ...asArray<string>(item.additions).map((a) => `+ ${a}`),
    ...asArray<Parameters<typeof formatExtra>[0]>(item.extras).map((e) => `+ ${formatExtra(e)}`),
  ]
}

/**
 * `order_items` is exploded by the checkout (one row per unit of a deal), so the
 * raw rows are not lines. Prices come from the group, modifiers from the first
 * raw row that produced each line — a group only exists because every member
 * shared the same name, price and notes, so its modifiers match.
 */
export function groupAccountLines(items: OrderItem[], totalPaid?: number): AccountLines {
  const grouped = groupOrderItems(
    items.map((item) => ({
      item_name: item.item_name,
      quantity: item.quantity,
      unit_price: item.unit_price,
      notes: item.notes,
    })),
    totalPaid,
  )

  const modifiersByKey = new Map<string, string[]>()
  for (const item of items) {
    const name = (item.item_name ?? '').trim() || 'Item'
    const key = [name, Math.round(item.unit_price * 100), item.notes?.trim() ?? ''].join('|')
    if (!modifiersByKey.has(key)) modifiersByKey.set(key, modifiersOf(item))
  }

  return {
    lines: grouped.rows.map((row) => ({
      ...row,
      modifiers: modifiersByKey.get(row.key) ?? [],
    })),
    rowsSum: grouped.rowsSum,
    dealPricingApplied: grouped.dealPricingApplied,
  }
}
