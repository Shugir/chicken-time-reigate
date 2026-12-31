'use client'

import { useEffect, useState } from 'react'
import type { HomeRows as Rows } from '@/lib/homepage/server'
import { CardRow } from './CardRow'

/**
 * The deals and the products, chosen by staff in Design Page > HomePage. An empty row is left out.
 *
 * The homepage is served from a cache, so after a quiet night the first visitor could get a deal
 * that has ended or yesterday's price. The page asks for today's rows as soon as it opens.
 */
export function HomeRows({ initial }: { initial: Rows }) {
  const [rows, setRows] = useState(initial)
  useEffect(() => {
    fetch('/api/homepage', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error(`HTTP ${res.status}`))))
      .then(setRows)
      .catch((err) => console.error('Homepage rows not refreshed:', err))
  }, [])

  return (
    <>
      {rows.deals.length > 0 && (
        <CardRow posters id="home-deals" background="bg-white" eyebrow="Meal Deals" title="GRAB A" accent="DEAL TODAY."
          cards={rows.deals} more={{ href: '/deals', label: 'ALL DEALS' }} />
      )}
      {rows.products.length > 0 && (
        <CardRow id="home-products" background="bg-gray-50" eyebrow="Fan Favourites" title="WHAT REIGATE" accent="CAN'T STOP ORDERING."
          cards={rows.products} more={{ href: '/order', label: 'FULL MENU' }} />
      )}
    </>
  )
}
