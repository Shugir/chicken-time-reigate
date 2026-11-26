'use client'

import { useRouter } from 'next/navigation'
import { ShoppingCart, X, Minus, Plus, ChevronRight, Pencil } from 'lucide-react'
import { itemIdOfKey } from '@/lib/cart-lines'
import type { Deal } from '@/lib/deal-engine'
import { lineUnitPrice, type MenuItem } from '@/lib/menu-items'
import { formatExtra } from '@/lib/order-modifiers'
import { cartTotal } from './totals'
import { useDealQuote } from './useDealQuote'
import { unitCounts } from './deal-lines'
import type { Cart, CartEntry } from './types'

/** One drawer row: a plain item line, or a deal with no item of its own. */
type LineItem = { key: string; entry: CartEntry; item?: MenuItem; deal?: CartEntry['deal'] }

/** Slide-over cart: quantities, option chips, subtotal and checkout. */
export function CartDrawer({ cart, menuItems, deals, storeOpen, onClose, onAdd, onRemove, fulfillmentMode }: {
  cart: Cart
  menuItems: MenuItem[]
  /** Live deals, so a deal line's Edit goes back to its builder. */
  deals: Deal[]
  storeOpen: boolean
  onClose: () => void
  onAdd: (key: string) => void
  onRemove: (key: string) => void
  fulfillmentMode: 'delivery' | 'pickup'
}) {
  const router = useRouter()
  const lineItems = Object.entries(cart)
    .filter(([, entry]) => entry.qty > 0)
    .flatMap(([key, entry]): LineItem[] => {
      // A deal is one line; its units are listed under it
      if (entry.deal) return [{ key, entry, deal: entry.deal }]
      const item = menuItems.find((m) => m.id === itemIdOfKey(key))
      return item ? [{ key, entry, item }] : []
    })

  const subtotal = cartTotal(cart, menuItems)
  const dealDiscount = useDealQuote(cart)
  // Delivery is priced at checkout, so the drawer's total is the dish total only.
  const dishesTotal = Math.max(0, subtotal - dealDiscount)

  function handleCheckout() {
    // Checkout prices per menu item, so a deal goes in as its units; matchDeals then finds the bundle
    const cartPayload = lineItems.flatMap(({ entry, item, deal }) => {
      if (deal) {
        return deal.units.flatMap((u) => {
          const unitItem = menuItems.find((m) => m.id === u.item_id)
          if (!unitItem) return []
          return Array.from({ length: entry.qty }, () => ({
            menu_item_id: unitItem.id,
            name: unitItem.name,
            price: unitItem.price,
            quantity: 1,
            totalPrice: unitItem.price,
            spicy_level: u.selection.spicy_level,
            extras: u.selection.extras,
            removals: u.selection.removals,
            additions: u.selection.additions,
            notes: u.selection.notes?.trim() || undefined,
          }))
        })
      }
      const unit = lineUnitPrice(item!, entry)
      return {
        menu_item_id: item!.id,
        name: item!.name,
        price: unit,
        quantity: entry.qty,
        totalPrice: unit * entry.qty,
        spicy_level: entry.spicy_level,
        extras: entry.extras,
        removals: entry.removals,
        additions: entry.additions ?? [],
        notes: entry.notes?.trim() || undefined,
      }
    })
    sessionStorage.setItem('pendingCart', JSON.stringify(cartPayload))
    sessionStorage.setItem('fulfillment_mode', fulfillmentMode)
    router.push('/checkout')
  }

  return (
    <>
      <div className="fixed inset-0 bg-black/30 z-40" onClick={onClose} />
      <div className="fixed right-0 top-0 h-full w-full max-w-sm bg-white z-50 flex flex-col border-l border-zinc-100">
        <div className="flex items-center justify-between px-6 py-5 border-b border-zinc-100">
          <div className="flex items-center gap-2.5">
            <ShoppingCart size={17} className="text-zinc-700" />
            <h2 className="font-heading font-bold text-base text-zinc-900">Your Order</h2>
          </div>
          <button
            onClick={onClose}
            aria-label="Close cart"
            className="w-8 h-8 rounded-full hover:bg-zinc-100 flex items-center justify-center transition-colors text-zinc-400 hover:text-zinc-700"
          >
            <X size={16} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-zinc-50">
          {lineItems.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-full gap-3 text-zinc-300 p-8">
              <ShoppingCart size={40} strokeWidth={1} />
              <p className="text-sm font-medium text-zinc-400">Your cart is empty</p>
              <p className="text-xs text-zinc-300 text-center">Add items from the menu to get started</p>
            </div>
          ) : (
            lineItems.map(({ key, item, entry, deal }) => deal ? (
              <div key={key} className="px-6 py-4">
                <div className="flex items-start justify-between gap-3">
                  <p className="min-w-0 text-sm font-semibold text-zinc-900 truncate">{deal.name} Deal</p>
                  <p className="shrink-0 text-sm font-semibold text-zinc-900 tabular-nums">
                    £{(deal.price * entry.qty).toFixed(2)}
                  </p>
                </div>
                {/* What the deal includes, counted, in the order it was built */}
                <ul className="mt-1.5 space-y-0.5 border-l-2 border-zinc-100 pl-2">
                  {unitCounts(deal.units, menuItems).map(([name, n]) => (
                    <li key={name} className="text-xs text-zinc-500">
                      {name} x {n * entry.qty}
                    </li>
                  ))}
                </ul>
                <div className="mt-2 flex items-center justify-between gap-3">
                  {deals.some((d) => d.id === deal.id) && (
                    <button
                      type="button"
                      onClick={() => { onClose(); router.push(`/order/deal/${deal.id}?edit=${key}`) }}
                      className="min-h-[32px] inline-flex items-center gap-1 text-xs font-bold uppercase tracking-wide text-brand-red hover:underline"
                    >
                      <Pencil size={12} /> Edit
                    </button>
                  )}
                  <div className="flex items-center gap-2 shrink-0 ml-auto">
                    <button
                      onClick={() => onRemove(key)}
                      aria-label={`Remove one ${deal.name}`}
                      className="w-6 h-6 rounded-full border border-zinc-200 text-zinc-500 hover:bg-zinc-100 flex items-center justify-center transition-colors"
                    >
                      <Minus size={10} />
                    </button>
                    <span className="w-4 text-center text-sm font-bold text-zinc-900">{entry.qty}</span>
                    <button
                      onClick={() => onAdd(key)}
                      aria-label={`Add one more ${deal.name}`}
                      className="w-6 h-6 rounded-full bg-zinc-900 text-white hover:bg-zinc-700 flex items-center justify-center transition-colors"
                    >
                      <Plus size={10} />
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <div key={key} className="flex items-start gap-3 px-6 py-4">
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold text-zinc-900 truncate">{item!.name}</p>
                  <p className="text-xs text-zinc-400 mt-0.5">
                    £{(lineUnitPrice(item!, entry) * entry.qty).toFixed(2)}
                  </p>
                  {(entry.spicy_level || entry.removals.length > 0 || entry.additions.length > 0 || entry.extras.length > 0) && (
                    <div className="mt-1.5 flex flex-wrap gap-1">
                      {entry.spicy_level && (
                        <span className="text-[10px] font-medium border border-orange-200 text-orange-700 px-1.5 py-0.5 rounded">Spicy: {entry.spicy_level}</span>
                      )}
                      {entry.removals.map((r) => (
                        <span key={r} className="text-[10px] font-medium border border-red-200 text-red-600 px-1.5 py-0.5 rounded">{r}</span>
                      ))}
                      {entry.additions.map((a) => (
                        <span key={a} className="text-[10px] font-medium border border-zinc-200 text-zinc-600 px-1.5 py-0.5 rounded">+ {a}</span>
                      ))}
                      {entry.extras.map((e) => (
                        <span key={`${e.category ?? ''}-${e.name}`} className="text-[10px] font-medium border border-green-200 text-green-700 px-1.5 py-0.5 rounded">+ {formatExtra(e)}</span>
                      ))}
                    </div>
                  )}
                  {entry.notes && (
                    <p className="mt-1.5 text-xs text-amber-700 bg-amber-50 rounded px-2 py-1 italic">
                      {entry.notes}
                    </p>
                  )}
                </div>
                <div className="flex items-center gap-2 shrink-0 pt-0.5">
                  <button
                    onClick={() => onRemove(key)}
                    aria-label={`Remove one ${item!.name}`}
                    className="w-6 h-6 rounded-full border border-zinc-200 text-zinc-500 hover:bg-zinc-100 flex items-center justify-center transition-colors"
                  >
                    <Minus size={10} />
                  </button>
                  <span className="w-4 text-center text-sm font-bold text-zinc-900">{entry.qty}</span>
                  <button
                    onClick={() => onAdd(key)}
                    aria-label={`Add one more ${item!.name}`}
                    className="w-6 h-6 rounded-full bg-zinc-900 text-white hover:bg-zinc-700 flex items-center justify-center transition-colors"
                  >
                    <Plus size={10} />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>

        {lineItems.length > 0 && (
          <div className="border-t border-zinc-100 px-6 py-5 space-y-3 bg-zinc-50/50">
            {!storeOpen && (
              <div className="border border-red-200 rounded-xl px-3 py-2.5 text-center text-xs font-semibold text-red-600">
                Store is currently closed — orders disabled
              </div>
            )}
            <div className="flex justify-between text-sm text-zinc-500">
              <span>Subtotal</span><span className="text-zinc-900 font-semibold">£{subtotal.toFixed(2)}</span>
            </div>
            {dealDiscount > 0 && (
              <>
                <div className="flex justify-between text-sm text-green-700">
                  <span>Deal saving</span><span className="font-semibold">−£{dealDiscount.toFixed(2)}</span>
                </div>
                <div className="flex justify-between text-sm font-bold text-zinc-900 border-t border-zinc-100 pt-3">
                  <span>Total</span><span>£{dishesTotal.toFixed(2)}</span>
                </div>
              </>
            )}
            <div className="flex justify-between text-xs text-zinc-400">
              <span>{fulfillmentMode === 'pickup' ? 'Collection' : 'Delivery'}</span>
              <span>{fulfillmentMode === 'pickup' ? 'Free' : 'calculated at checkout'}</span>
            </div>
            <button
              onClick={handleCheckout}
              disabled={!storeOpen}
              className="w-full bg-brand-red hover:bg-red-700 disabled:opacity-50 disabled:cursor-not-allowed text-white font-semibold py-3.5 rounded-xl flex items-center justify-center gap-2 transition-colors"
            >
              <span>Checkout</span><ChevronRight size={15} />
            </button>
          </div>
        )}
      </div>
    </>
  )
}
