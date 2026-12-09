'use client'

import { useEffect, useState } from 'react'
import { CartDrawer } from '@/components/Cart/CartDrawer'
import type { CartEntry } from '@/components/Cart/types'
import { changeLineQty } from '@/lib/cart-lines'
import { dbToMenuItem, type DbMenuItem, type MenuItem } from '@/lib/menu-items'
import { useCart } from '@/lib/use-cart'
import { getStoreSettings } from '@/lib/store-settings-client'
import type { Deal } from '@/lib/deal-engine'

/**
 * The cart drawer for pages that have none of their own (Home, About, Contact...).
 * Mounted only while open, so it reads the saved cart fresh each time.
 */
export function StandaloneCartDrawer({ onClose }: { onClose: () => void }) {
  const [cart, setCart] = useCart<CartEntry>()
  const [menuItems, setMenuItems] = useState<MenuItem[]>([])
  const [deals, setDeals] = useState<Deal[]>([])
  const [storeOpen, setStoreOpen] = useState(true)

  useEffect(() => {
    fetch('/api/menu-items')
      .then((r) => (r.ok ? r.json() : []))
      .then((rows: DbMenuItem[]) => setMenuItems(rows.map(dbToMenuItem)))
      .catch(() => {})
    fetch('/api/deals/active')
      .then((r) => (r.ok ? r.json() : []))
      .then((rows: Deal[]) => setDeals(Array.isArray(rows) ? rows : []))
      .catch(() => {})
    getStoreSettings()
      .then((data) => { if (data) setStoreOpen(data.isCurrentlyOpen ?? data.is_open ?? true) })
      .catch(() => {})
  }, [])

  return (
    <CartDrawer
      cart={cart}
      menuItems={menuItems}
      deals={deals}
      storeOpen={storeOpen}
      onClose={onClose}
      onAdd={(key) => setCart((p) => changeLineQty(p, key, 1))}
      onRemove={(key) => setCart((p) => changeLineQty(p, key, -1))}
      fulfillmentMode="delivery"
    />
  )
}
