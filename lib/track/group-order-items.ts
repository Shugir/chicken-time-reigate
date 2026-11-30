// Collapses the order_items rows a checkout explodes — one row per unit of a
// deal — into lines a customer can read. Pure and display-only: nothing here
// writes, and /api/track keeps returning the raw rows it always has.

export interface RawOrderItem {
  item_name: string | null
  quantity: number
  unit_price: number
  /** Present only if the caller selected it; a free reward line explains itself here. */
  notes?: string | null
  /** Present only if the caller selected it, for grouping a deal's rows into a pack. */
  id?: string
  deal_id?: string | null
  /** Present only if the caller selected it: which box, and what one box cost. */
  deal_instance?: number | null
  deal_unit_price?: number | null
}

export interface GroupedRow {
  key: string
  name: string
  quantity: number
  unitPrice: number
  total: number
  note: string | null
}

export interface GroupedOrder {
  rows: GroupedRow[]
  /** What the lines would cost at menu price: the figure that may exceed what was paid. */
  rowsSum: number
  /**
   * The lines cost more than the customer paid, so a deal must have taken the
   * difference off. The receipt cannot show per-line prices when this is true:
   * they would sum to a number larger than the paid total.
   */
  dealPricingApplied: boolean
}

const round2 = (n: number) => Math.round(n * 100) / 100

/**
 * Lines are the same only if everything a customer sees about them matches:
 * name, price and notes. A free reward line (price 0, "Free reward item") must
 * never merge into the paid line for the same food.
 */
function keyOf(item: RawOrderItem, name: string): string {
  return [name, Math.round(item.unit_price * 100), item.notes?.trim() ?? ''].join('|')
}

export function groupOrderItems(items: RawOrderItem[], totalPaid?: number): GroupedOrder {
  const merged = new Map<string, GroupedRow>()

  for (const item of items) {
    const name = (item.item_name ?? '').trim() || 'Item'
    const key = keyOf(item, name)
    const unitPrice = round2(item.unit_price)
    const existing = merged.get(key)
    if (existing) {
      existing.quantity += item.quantity
      existing.total = round2(existing.total + unitPrice * item.quantity)
      continue
    }
    merged.set(key, {
      key,
      name,
      quantity: item.quantity,
      unitPrice,
      total: round2(unitPrice * item.quantity),
      note: item.notes?.trim() || null,
    })
  }

  const rows = [...merged.values()]
  const rowsSum = round2(rows.reduce((sum, row) => sum + row.total, 0))
  const paid = typeof totalPaid === 'number' && Number.isFinite(totalPaid) ? round2(totalPaid) : null

  // Half a penny of tolerance: 0.1 + 0.2 must not read as a deal.
  const dealPricingApplied = paid !== null && paid > 0 && rowsSum - paid > 0.005

  return { rows, rowsSum, dealPricingApplied }
}
