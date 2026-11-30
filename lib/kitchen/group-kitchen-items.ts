// Groups a kitchen ticket's lines so staff read "8× Chicken Meal" instead of eight
// rows. Two units merge only when the product AND every customisation AND the item note
// are identical — a difference the kitchen would otherwise miss must stay visible.
//
// Pure: no database, no React, so the merging rules are testable on their own.

export interface KitchenExtra {
  name: string
  price?: number
  qty?: number
}

export interface KitchenItem {
  id: string
  item_name: string | null
  quantity: number
  unit_price: number
  extras: KitchenExtra[]
  removals: string[]
  spicy_level?: string | null
  additions?: string[] | null
  notes: string | null
}

export interface KitchenLine {
  /** Stable key for React, derived from the grouping signature. */
  key: string
  name: string
  quantity: number
  unitPrice: number
  lineTotal: number
  /** Everything that makes this line different from a plain one, ready to render. */
  customisations: string[]
  spicy: string | null
  notes: string | null
}

const sortedNames = (values: (string | null | undefined)[]) =>
  [...new Set(values.filter((v): v is string => Boolean(v && v.trim())))]
    .map((v) => v.trim())
    .sort()

function signature(item: KitchenItem): string {
  const extras = (item.extras ?? [])
    .map((e) => `${e.name}×${e.qty ?? 1}`)
    .sort()
    .join(',')
  return [
    item.item_name ?? '\u0000', // a null name never merges into a named line
    (item.spicy_level ?? '').trim(),
    (item.additions ?? []).map((a) => a.trim()).sort().join(','),
    sortedNames(item.removals ?? []).join(','),
    extras,
    (item.notes ?? '').trim(),
  ].join('|')
}

export function groupKitchenItems(items: KitchenItem[]): KitchenLine[] {
  const byKey = new Map<string, KitchenLine>()

  for (const item of items) {
    const key = signature(item)
    const existing = byKey.get(key)
    if (existing) {
      existing.quantity += item.quantity
      existing.lineTotal += item.unit_price * item.quantity
      continue
    }

    // The customisation labels the kitchen must read, in a stable order.
    const customisations: string[] = []
    if (item.spicy_level?.trim()) customisations.push(item.spicy_level.trim())
    for (const extra of item.extras ?? []) {
      const qty = extra.qty && extra.qty > 1 ? ` ×${extra.qty}` : ''
      customisations.push(`${extra.name}${qty}`)
    }
    for (const addition of item.additions ?? []) if (addition?.trim()) customisations.push(addition.trim())
    for (const removal of sortedNames(item.removals ?? [])) customisations.push(`No ${removal}`)

    byKey.set(key, {
      key: `${key}#${byKey.size}`,
      name: item.item_name ?? 'Item',
      quantity: item.quantity,
      unitPrice: item.unit_price,
      lineTotal: item.unit_price * item.quantity,
      customisations,
      spicy: item.spicy_level?.trim() || null,
      notes: item.notes?.trim() || null,
    })
  }

  return [...byKey.values()]
}
