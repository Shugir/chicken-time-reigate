'use client'

import { useEffect, useState } from 'react'
import { itemIdOfKey } from '@/lib/cart-lines'
import type { Cart } from './types'

/** Signature joiner. Menu ids are UUIDs, so the separator is never part of one. */
const UNIT_SEP = '|'

/**
 * The cart's deal discount, as `/api/deals/quote` prices it — the same matchDeals
 * pass `/checkout` runs, so the drawer never shows a price checkout then undercuts.
 * Returns 0 while the request is in flight, on error, or for an empty cart.
 */
export function useDealQuote(cart: Cart): number {
  const [totalDiscount, setTotalDiscount] = useState(0)

  // Identity of the priced cart: item id + quantity per line. A deal line prices as its units,
  // matching how checkout expands it. Options never change deal matching.
  const signature = Object.entries(cart)
    .filter(([, entry]) => entry.qty > 0)
    .flatMap(([key, entry]) =>
      entry.deal
        ? entry.deal.units.flatMap((u) => Array.from({ length: entry.qty }, () => `${u.item_id}${UNIT_SEP}1`))
        : [`${itemIdOfKey(key)}${UNIT_SEP}${entry.qty}`],
    )
    .sort()
    .join(',')

  useEffect(() => {
    if (!signature) return
    const items = signature.split(',').map((pair) => {
      const [id, qty] = pair.split(UNIT_SEP)
      return { menu_item_id: id, quantity: Number(qty) }
    })

    // Guard against a stale response overwriting a newer cart's discount.
    let cancelled = false
    fetch('/api/deals/quote', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ items }),
    })
      .then((r) => r.json())
      .then((data) => {
        if (cancelled) return
        setTotalDiscount(Number(data?.totalDiscount) || 0)
      })
      .catch(() => {
        if (!cancelled) setTotalDiscount(0)
      })
    return () => { cancelled = true }
  }, [signature])

  // The quote is keyed to a cart, so an emptied cart has no discount — derived
  // rather than reset in the effect, which would render twice on every empty.
  return signature ? totalDiscount : 0
}
