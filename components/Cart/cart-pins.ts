// The pins a deals quote needs: what each deal box actually costs, and the units it
// expanded into. A menu cart of loose items sends none, and the server prices it the old
// way; a cart of deal boxes sends one pin per box, so the server charges exactly the
// boxes that were built and never a second deal it finds inside them.
//
// Pure, so the shape the drawer and checkout send is pinned by a test.

import type { Cart } from './types'

export interface CartPin {
  item_ids: string[]
  price: number
}

/** One pin per box of each deal line, in cart order. Standalone lines are not pinned. */
export function cartPins(cart: Cart): CartPin[] {
  const pins: CartPin[] = []
  for (const entry of Object.values(cart)) {
    if (entry.qty <= 0 || !entry.deal) continue
    // A deal line's price is what one box cost when it was built.
    for (let n = 0; n < entry.qty; n += 1) {
      pins.push({ item_ids: entry.deal.units.map((u) => u.item_id), price: entry.deal.price })
    }
  }
  return pins
}
