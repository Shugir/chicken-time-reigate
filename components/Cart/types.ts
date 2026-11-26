import type { SelectedExtra } from '@/lib/order-modifiers'
import type { DealUnit } from './deal-lines'

/** One cart line: a menu item plus the options it was added with, or a whole deal. */
export interface CartEntry {
  qty: number
  spicy_level?: string
  removals: string[]
  additions: string[]
  extras: SelectedExtra[]
  notes?: string
  /** Set on a deal line: the deal and its units, which replace this line's menu item. */
  deal?: { id: string; name: string; price: number; units: DealUnit[] }
}

export type Cart = Record<string, CartEntry>
