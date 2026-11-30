// Turns an order's flat `order_items` rows into the two blocks a cook, packer and driver
// actually work from: each Deal Box with its contents, and everything else on its own.
// Pure — no React, no database — so the grouping rules are testable on their own.

export interface PackingExtra {
  name: string
  price?: number
  qty?: number
  /** Which option group the extra came from, when it is a routed choice. */
  category?: string
}

/** The fields of `order_items` the packing view reads. */
export interface PackingItem {
  id: string
  item_name: string | null
  quantity: number
  unit_price: number
  extras?: PackingExtra[] | null
  removals?: string[] | null
  spicy_level?: string | null
  additions?: string[] | null
  notes?: string | null
  /** Set when the row belongs to a deal. NULL on standalone rows and on legacy orders. */
  deal_id?: string | null
  /**
   * Which deal box this row belongs to within the order (1, 2, …). Two identical boxes
   * share a deal_id; two boxes customised differently must not merge, so they also
   * differ here.
   */
  deal_instance?: number | null
}

export interface PackingLine {
  /** Stable React key, derived from the grouping signature. */
  key: string
  name: string
  quantity: number
  unitPrice: number
  /** Menu-price total for this line: what the contents are worth, not what was paid. */
  lineTotal: number
  /** Modifiers, spice levels and removals, ready to render in a highlight colour. */
  customisations: string[]
  removals: string[]
  notes: string | null
}

export interface PackingPack {
  dealId: string
  /** Which box of this deal within the order, when the order holds more than one shape. */
  instance: number | null
  /** How many of this deal the order holds, counted from its smallest slot. */
  quantity: number
  /** Total child units in the pack, so chips and sides can be portioned. */
  itemCount: number
  /** Menu prices of the children: what the box's contents are worth. */
  linesValue: number
  /**
   * What the order actually paid for this deal's boxes, or null when it never recorded
   * it (a legacy order, or one still being prepared). Null means no saving may be shown.
   */
  paid: number | null
  lines: PackingLine[]
}

export interface PackingIndividuals {
  itemCount: number
  linesValue: number
  lines: PackingLine[]
}

export interface PackingView {
  packs: PackingPack[]
  individuals: PackingIndividuals
  /** The order-level note, shown once and prominently. */
  customerNotes: string | null
}

const round2 = (n: number) => Math.round(n * 100) / 100

const clean = (values: (string | null | undefined)[]) => [
  ...new Set(values.filter((v): v is string => Boolean(v && v.trim())).map((v) => v.trim())),
]

/** Two rows merge only when the kitchen could not tell them apart. */
function signature(item: PackingItem): string {
  const extras = (item.extras ?? [])
    .map((e) => `${e.name}x${e.qty ?? 1}`)
    .sort()
    .join(',')
  return [
    item.item_name ?? '\u0000',
    (item.spicy_level ?? '').trim(),
    clean(item.additions ?? []).sort().join(','),
    clean(item.removals ?? []).sort().join(','),
    extras,
    (item.notes ?? '').trim(),
  ].join('|')
}

function customisationsOf(item: PackingItem): { all: string[]; removals: string[] } {
  // Every label carries its own marker: "+ Foo" for something added, "NO BAR" for a
  // removal. Renderers print the label as-is, so the marker is never doubled.
  const label = (text: string) => text.replace(/^\+\s*/, '').trim()
  const removals = clean(item.removals ?? []).sort().map((r) => `NO ${r.toUpperCase()}`)
  const all: string[] = []
  if (item.spicy_level?.trim()) all.push(item.spicy_level.trim())
  for (const extra of item.extras ?? []) {
    const qty = extra.qty && extra.qty > 1 ? ` x${extra.qty}` : ''
    all.push(`+ ${label(extra.name)}${qty}`)
  }
  for (const addition of clean(item.additions ?? [])) all.push(`+ ${label(addition)}`)
  all.push(...removals)
  return { all, removals }
}

/** Groups rows into lines, first appearance first, then drops them into a block. */
function toLines(items: PackingItem[]): PackingLine[] {
  const byKey = new Map<string, PackingLine>()
  for (const item of items) {
    const key = signature(item)
    const existing = byKey.get(key)
    if (existing) {
      existing.quantity += item.quantity
      existing.lineTotal = round2(existing.lineTotal + item.unit_price * item.quantity)
      continue
    }
    const { all, removals } = customisationsOf(item)
    byKey.set(key, {
      key: `${key}#${byKey.size}`,
      name: item.item_name ?? 'Item',
      quantity: item.quantity,
      unitPrice: item.unit_price,
      lineTotal: round2(item.unit_price * item.quantity),
      customisations: all,
      removals,
      notes: item.notes?.trim() || null,
    })
  }
  return [...byKey.values()]
}

const sumUnits = (items: PackingItem[]) => items.reduce((s, i) => s + i.quantity, 0)
const sumValue = (items: PackingItem[]) => round2(items.reduce((s, i) => s + i.unit_price * i.quantity, 0))

/**
 * How many boxes this deal makes. With slot minimums (from the deal's config) it is the
 * child count over the smallest slot, which is exact. Without them — a legacy order, or
 * a deal since deleted — it falls back to the count of the rarest child, so the board
 * understates the number of boxes rather than inventing extras that were never paid for.
 */
function packQuantity(rows: PackingItem[], slotMinimums?: Record<string, number>): number {
  const unitRows = rows.filter((r) => r.quantity > 0)
  if (unitRows.length === 0) return 0
  if (slotMinimums) {
    // Each slot's unit count over that slot's minimum per box, taking the smallest —
    // the number of complete boxes the contents fill.
    const per = unitRows.map((r) => r.quantity / (slotMinimums[r.item_name ?? ''] ?? 1))
    return Math.max(1, Math.floor(Math.min(...per)))
  }
  // No config to count from (legacy order, or the deal has since been deleted): one box,
  // the honest minimum, rather than inferring boxes that may not have been paid for.
  return 1
}

export function buildPackingView(
  items: PackingItem[],
  options: {
    customerNotes?: string | null
    /** slot label -> minimum units per deal, so a pack's quantity can be counted */
    slotMinimums?: Record<string, number>
    /** deal_id -> what the order paid for one box of it (from the cart line at checkout) */
    dealPrices?: Record<string, number>
  } = {},
): PackingView {
  const dealRows = items.filter((i) => Boolean(i.deal_id))
  const individualRows = items.filter((i) => !i.deal_id)

  // One pack per deal box, in the order the order first met it. Two identical boxes share
  // a deal_id and merge into one pack; two boxes customised differently differ in
  // deal_instance, so they stay apart and each keeps its own note.
  const byPack = new Map<string, { dealId: string; instance: number | null; rows: PackingItem[] }>()
  for (const row of dealRows) {
    const id = row.deal_id as string
    const instance = row.deal_instance ?? null
    const key = `${id}#${instance ?? ''}`
    const found = byPack.get(key)
    if (found) found.rows.push(row)
    else byPack.set(key, { dealId: id, instance, rows: [row] })
  }

  const packs: PackingPack[] = [...byPack.values()].map(({ dealId, instance, rows }) => {
    const quantity = packQuantity(rows, options.slotMinimums)
    return {
      dealId,
      instance,
      quantity,
      itemCount: sumUnits(rows),
      linesValue: sumValue(rows),
      // One box's price times the boxes held. Null when the order never recorded it.
      paid: options.dealPrices?.[dealId] != null ? round2(options.dealPrices[dealId] * quantity) : null,
      lines: toLines(rows),
    }
  })

  return {
    packs,
    individuals: {
      itemCount: sumUnits(individualRows),
      linesValue: sumValue(individualRows),
      lines: toLines(individualRows),
    },
    customerNotes: options.customerNotes?.trim() || null,
  }
}
