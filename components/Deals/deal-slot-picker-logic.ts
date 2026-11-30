export interface SlotPick { item_id: string; qty: number }
export interface SlotGroup { min_qty: number; max_qty: number }

/**
 * The products a slot actually offers: everything in stock. Mirrors lib/deal-page.ts
 * slotItems(), which is what the builder renders — an unavailable product is neither
 * shown nor selectable, so it must never be counted as a choice or auto-filled.
 */
export function selectableOptions<T extends { is_available?: boolean }>(items: T[]): T[] {
  return items.filter((i) => i.is_available !== false)
}

/** What the customer could ever put in this slot: its in-stock options, counted. */
export function slotOptionCount(items: { is_available?: boolean }[]): number {
  return selectableOptions(items).length
}

export function slotQty(picks: SlotPick[]): number {
  return picks.reduce((s, p) => s + p.qty, 0)
}

export function isSelectionComplete(groups: SlotGroup[], picksByGroup: Record<number, SlotPick[]>): boolean {
  return groups.every((g, i) => {
    const count = slotQty(picksByGroup[i] ?? [])
    return count >= g.min_qty && count <= g.max_qty
  })
}

export interface UpgradeLine { price: number; qty: number }

/** Sum of the chosen upgrade lines at their menu price, rounded to 2dp. */
export function upgradesTotal(lines: UpgradeLine[]): number {
  return Math.round(lines.reduce((s, l) => s + l.price * l.qty, 0) * 100) / 100
}

/** How many units a slot wants by default. A missing or 0 min_qty still preselects one. */
export function defaultQty(minQty: number | null | undefined): number {
  return minQty && minQty > 0 ? minQty : 1
}

/**
 * A slot with exactly one item to choose from has no choice to make, so it starts filled
 * with that item at the slot's minimum. Multi-option slots start empty: picking is the
 * customer's job. Never fills past max_qty.
 */
export function preselectQty(availableItemCount: number, minQty: number | null | undefined, maxQty?: number | null): number {
  if (availableItemCount !== 1) return 0
  const want = defaultQty(minQty)
  return maxQty && maxQty > 0 ? Math.min(want, maxQty) : want
}

/**
 * What the "N of M selected" header counts. An included-as-standard slot is filled without
 * the customer doing anything, so it is shown separately and left out of this count.
 */
export function countedQty(
  picksByGroup: Record<number, SlotPick[]>, groups: SlotGroup[], includedGroups?: ReadonlySet<number>,
): number {
  return groups.reduce((n, _, gi) => (includedGroups?.has(gi) ? n : n + slotQty(picksByGroup[gi] ?? [])), 0)
}

export interface StepperState {
  canDecrement: boolean
  canIncrement: boolean
  /** Shown between the buttons: how much of the slot the step would not move. */
  hint: '' | 'Min' | 'Full'
}

/**
 * What a slot's −/+ stepper may do. The buttons raise and lower that one item, so each is
 * limited by the slot as a whole: + stops at max_qty, − stops at how many units the slot
 * cannot do without (its minimum, and at least one, since the slot then has nothing left).
 */
export function stepperState(slotQty: number, minQty: number | null | undefined, maxQty: number | null | undefined): StepperState {
  const floor = Math.min(defaultQty(minQty), maxQty && maxQty > 0 ? maxQty : Infinity)
  const full = Boolean(maxQty && maxQty > 0) && slotQty >= (maxQty as number)
  return {
    canDecrement: slotQty > floor,
    canIncrement: !full,
    hint: full ? 'Full' : slotQty <= floor ? 'Min' : '',
  }
}

/** Rebuilds a slot's units around one item at `qty`, keeping the units that already exist. */
export function setItemQty<T extends { item_id: string }>(units: T[], itemId: string, qty: number, make: (n: number) => T): T[] {
  const others = units.filter((u) => u.item_id !== itemId)
  const mine = units.filter((u) => u.item_id === itemId)
  return [...others, ...mine.slice(0, qty), ...Array.from({ length: Math.max(0, qty - mine.length) }, (_, k) => make(mine.length + k))]
}

/**
 * #1, #2… down a slot: units of the same item are numbered in the order they were picked, so
 * "Chicken Meal #3" stays the same meal while the customer edits it.
 */
export function unitNumbers(units: { item_id: string }[]): number[] {
  const seen = new Map<string, number>()
  return units.map((u) => {
    const n = (seen.get(u.item_id) ?? 0) + 1
    seen.set(u.item_id, n)
    return n
  })
}

