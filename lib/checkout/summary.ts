// Turns the flat checkout line array into something a customer can read: one card
// per deal, identical standalone lines merged, and a subtotal that equals what
// those cards show. Pure and display-only: the payload charged is untouched.

import { lineKey } from '@/lib/cart-lines'

export interface SummaryItem {
  id?: string
  menu_item_id: string
  name: string
  price: number
  quantity: number
  totalPrice: number
  spicy_level?: string
  extras: { name: string; price: number; qty?: number; category?: string }[]
  removals: string[]
  additions?: string[]
  notes?: string
  /** The deal this row was expanded from. Loose rows have none. */
  deal_id?: string
}

export interface DealCardInput {
  deal_id: string
  name: string
  price: number
  qty: number
  units: { item_id: string; item_name: string; slot: string }[]
}

export interface DealCard {
  deal_id: string
  name: string
  /** Unit price of one deal. */
  price: number
  quantity: number
  lineTotal: number
  /** What is inside one deal, counted, in the order it was built. */
  included: { name: string; count: number }[]
}

export interface StandaloneRow {
  key: string
  name: string
  quantity: number
  unitPrice: number
  total: number
  options: string
}

export interface Summary {
  deals: DealCard[]
  standalone: StandaloneRow[]
  /** Sum of the deal cards and merged rows: what the customer is shown. */
  displaySubtotal: number
  /** Sum of the raw payload rows, for comparing against real savings. */
  rowsSubtotal: number
  /** How much the deals saved. Shown as a note, never subtracted in Totals. */
  dealSaving: number
}

const round2 = (n: number) => Math.round(n * 100) / 100

/** A small, stable description of a line's options, for merging and display. */
function optionsOf(item: SummaryItem): { key: string; label: string } {
  const parts = [
    ...(item.spicy_level ? [`Spicy: ${item.spicy_level}`] : []),
    ...(item.removals ?? []).map((r) => `NO ${r}`),
    ...(item.additions ?? []).map((a) => `+ ${a}`),
    ...(item.extras ?? []).map((e) => (e.qty && e.qty > 1 ? `+ ${e.qty}× ${e.name}` : `+ ${e.name}`)),
  ]
  const note = item.notes?.trim()
  if (note) parts.push(note)
  return { key: parts.join('|'), label: parts.join(' · ') }
}

/**
 * Takes one box's units out of the rows, so neither a second box nor the loose list shows them.
 * A row can hold several units. The box's own rows go first, then rows that name no deal, which
 * is all a cart saved before rows were labelled has.
 */
function takeDealRows(rows: SummaryItem[], deal: DealCardInput): SummaryItem[] {
  const remaining = [...rows]
  for (const unit of deal.units) {
    const find = (dealId?: string) => remaining.findIndex((r) => r.menu_item_id === unit.item_id && r.deal_id === dealId)
    const own = find(deal.deal_id)
    const index = own === -1 ? find() : own
    if (index === -1) continue
    const row = remaining[index]
    if (row.quantity > 1) {
      remaining[index] = { ...row, quantity: row.quantity - 1, totalPrice: row.totalPrice - row.price }
    } else {
      remaining.splice(index, 1)
    }
  }
  return remaining
}

function mergeRows(rows: SummaryItem[]): StandaloneRow[] {
  const merged = new Map<string, StandaloneRow>()

  for (const row of rows) {
    const { key: optionsKey, label } = optionsOf(row)
    const key = `${lineKey(row.menu_item_id, row)}|${Math.round(row.price * 100)}`
    const unitPrice = Math.round(row.price * 100) / 100
    const existing = merged.get(key)
    if (existing) {
      existing.quantity += row.quantity
      existing.total = round2(existing.total + row.totalPrice)
      continue
    }
    const options = optionsKey.includes('|') ? label : optionsKey
    merged.set(key, {
      key,
      name: row.name,
      quantity: row.quantity,
      unitPrice,
      total: round2(row.totalPrice),
      options,
    })
  }

  return [...merged.values()]
}

export function buildSummary(rows: SummaryItem[], deals: DealCardInput[]): Summary {
  let remaining = [...rows]
  const cards: DealCard[] = []

  for (const deal of deals) {
    const unitCount = deal.units.length * Math.max(1, deal.qty)
    if (remaining.length === 0) continue

    // Take this deal's units out of the line list, repeating per quantity bought.
    for (let n = 0; n < Math.max(1, deal.qty); n += 1) {
      remaining = takeDealRows(remaining, deal)
    }
    if (unitCount === 0) continue

    const included = deal.units.reduce<{ name: string; count: number }[]>((acc, unit) => {
      const hit = acc.find((a) => a.name === unit.item_name)
      if (hit) hit.count += 1
      else acc.push({ name: unit.item_name, count: 1 })
      return acc
    }, [])

    cards.push({
      deal_id: deal.deal_id,
      name: deal.name,
      price: round2(deal.price),
      quantity: Math.max(1, deal.qty),
      lineTotal: round2(deal.price * Math.max(1, deal.qty)),
      included,
    })
  }

  const standalone = mergeRows(remaining)
  const displaySubtotal = round2(
    cards.reduce((s, c) => s + c.lineTotal, 0) + standalone.reduce((s, r) => s + r.total, 0),
  )
  const rowsSubtotal = round2(rows.reduce((s, r) => s + r.totalPrice, 0))

  return {
    deals: cards,
    standalone,
    displaySubtotal,
    rowsSubtotal,
    dealSaving: round2(Math.max(0, rowsSubtotal - displaySubtotal)),
  }
}
