'use client'

import { useEffect, useState } from 'react'
import { CartDrawer } from '@/components/Cart/CartDrawer'
import { CartPill } from '@/components/Cart/CartPill'
import { cartCount, cartTotal } from '@/components/Cart/totals'
import { CartEntry } from '@/components/Cart/types'
import { changeLineQty } from '@/lib/cart-lines'
import { dbToMenuItem, type DbMenuItem, type MenuItem } from '@/lib/menu-items'
import { useCart } from '@/lib/use-cart'
import { useOpenCartListener } from '@/lib/cart-events'
import { getStoreSettings } from '@/lib/store-settings-client'
import type { Deal as EngineDeal } from '@/lib/deal-engine'

/**
 * The cart pill and drawer the old flat Deals list had. The sections page is a
 * server component, so this client shell wraps it rather than the page losing
 * the ability to open the cart.
 */
export function DealsCartShell({ children }: { children: React.ReactNode }) {
  const [cart, setCart] = useCart<CartEntry>()
  const [cartOpen, setCartOpen] = useState(false)
  useOpenCartListener(() => setCartOpen(true))
  const [menuItems, setMenuItems] = useState<MenuItem[]>([])
  const [deals, setDeals] = useState<EngineDeal[]>([])
  const [storeOpen, setStoreOpen] = useState(true)

  useEffect(() => {
    fetch('/api/menu-items')
      .then((r) => (r.ok ? r.json() : []))
      .then((rows: DbMenuItem[]) => setMenuItems(rows.map(dbToMenuItem)))
      .catch(() => {})
    // For the cart total, which takes off deals loose items complete, and a deal line's Edit.
    fetch('/api/deals/active')
      .then((r) => (r.ok ? r.json() : []))
      .then((rows: EngineDeal[]) => setDeals(Array.isArray(rows) ? rows : []))
      .catch(() => {})
    getStoreSettings()
      .then((data) => { if (data) setStoreOpen(data.isCurrentlyOpen ?? data.is_open ?? true) })
      .catch(() => {})
  }, [])

  return (
    <>
      {children}
      <CartPill count={cartCount(cart)} total={cartTotal(cart, menuItems, deals)} onClick={() => setCartOpen(true)} />
      {cartOpen && (
        <CartDrawer
          cart={cart}
          menuItems={menuItems}
          deals={deals}
          storeOpen={storeOpen}
          onClose={() => setCartOpen(false)}
          onAdd={(key) => setCart((p) => changeLineQty(p, key, 1))}
          onRemove={(key) => setCart((p) => changeLineQty(p, key, -1))}
          fulfillmentMode="delivery"
        />
      )}
    </>
  )
}
