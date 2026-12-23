'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ShoppingCart, X, Minus, Plus, ChevronRight, Pencil } from 'lucide-react'
import { itemIdOfKey } from '@/lib/cart-lines'
import type { Deal } from '@/lib/deal-engine'
import { lineUnitPrice, type MenuItem } from '@/lib/menu-items'
import { formatExtra } from '@/lib/order-modifiers'
import { dealSaving } from '@/lib/pricing/cart-totals'
import { cartLinePrice, cartPricing, cartTotal, looseDeals } from './totals'
import { VatReceiptLines } from '@/components/VatReceiptLines'
import { useVatDisplay } from '@/lib/use-vat-display'
import { cartPins } from './cart-pins'
import { dealContents } from './deal-contents'
import { buildCheckoutPayload } from './checkout-payload'
import { PENDING_DEALS_KEY } from '@/lib/use-cart'
import { FulfillmentSwitch } from '@/components/fulfillment/FulfillmentSwitch'
import { ORDERING_PAUSED } from '@/lib/order-mode'
import { useFulfillment } from '@/lib/use-fulfillment'
import type { Cart, CartEntry } from './types'

/** One drawer row: a plain item line, or a deal with no item of its own. */
type LineItem = { key: string; entry: CartEntry; item?: MenuItem; deal?: CartEntry['deal'] }

/** Slide-over cart: quantities, option chips, subtotal and checkout. */
export function CartDrawer({ cart, menuItems, deals, storeOpen, onClose, onAdd, onRemove }: {
  cart: Cart
  menuItems: MenuItem[]
  /** Every live deal: what loose items may complete, and where a deal line's Edit goes back to. */
  deals: Deal[]
  storeOpen: boolean
  onClose: () => void
  onAdd: (key: string) => void
  onRemove: (key: string) => void
}) {
  const router = useRouter()
  const { mode, fulfillment } = useFulfillment()
  const lineItems = Object.entries(cart)
    .filter(([, entry]) => entry.qty > 0)
    .flatMap(([key, entry]): LineItem[] => {
      // A deal is one line; its units are listed under it
      if (entry.deal) return [{ key, entry, deal: entry.deal }]
      const item = menuItems.find((m) => m.id === itemIdOfKey(key))
      return item ? [{ key, entry, item }] : []
    })

  // One rule, shared with /checkout: a deal line already sits at its deal price, so the
  // saving is a note and never subtracted again. The saving itself comes from the one
  // canonical calculation, so this drawer, checkout's pill and its summary row all
  // print the same figure. Delivery is priced at checkout.
  const pricing = cartPricing(cart, menuItems, dealSaving(cart, menuItems))
  // Loose items that complete a deal earn it at checkout. The subtotal is before that saving,
  // so it is a deduction with its own line, as on /checkout.
  const completed = looseDeals(cart, menuItems, deals).applied
  const total = cartTotal(cart, menuItems, deals)
  const vat = useVatDisplay()

  function handleCheckout() {
    // Checkout prices per menu item, so a deal goes in as its units; matchDeals then finds the bundle.
    // `items` is unchanged: /api/checkout prices these rows and the order,
    // kitchen ticket and printer all read them. `deals` is a display-only
    // companion so checkout can group a deal into one card without touching it.
    const { items, deals } = buildCheckoutPayload(cart, menuItems)
    sessionStorage.setItem('pendingCart', JSON.stringify(items))
    sessionStorage.setItem(PENDING_DEALS_KEY, JSON.stringify(deals))
    // What each box cost, so checkout asks the server for the same figure this drawer shows.
    sessionStorage.setItem('pendingPins', JSON.stringify(cartPins(cart)))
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
              <div className="flex gap-2 pt-2">
                <Link
                  href="/order"
                  onClick={onClose}
                  className="px-4 py-2 rounded-lg bg-brand-red text-white text-sm font-semibold hover:bg-red-700 transition-colors"
                >
                  Browse menu
                </Link>
                <Link
                  href="/deals"
                  onClick={onClose}
                  className="px-4 py-2 rounded-lg border border-zinc-200 text-zinc-700 text-sm font-semibold hover:bg-zinc-50 transition-colors"
                >
                  See deals
                </Link>
              </div>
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
                {/* What the deal includes, counted, in the order it was built. A unit
                    the customer customised is split out of its identical siblings and
                    carries the same red/green chips a standalone item does. */}
                <ul className="mt-1.5 space-y-1 border-l-2 border-zinc-100 pl-2">
                  {dealContents(deal.units, menuItems, entry.qty).map((row) => (
                    <li key={row.key} className="text-xs text-zinc-500">
                      <span className="tabular-nums">{row.quantity}×</span> {row.name}
                      {(row.removals.length > 0 || row.additions.length > 0) && (
                        <div className="mt-1 flex flex-wrap gap-1">
                          {row.removals.map((r) => (
                            <span key={r} className="text-[10px] font-medium border border-red-200 text-red-600 px-1.5 py-0.5 rounded">NO {r}</span>
                          ))}
                          {row.additions.map((a) => (
                            <span key={a} className="text-[10px] font-medium border border-green-200 text-green-700 px-1.5 py-0.5 rounded">+ {a}</span>
                          ))}
                        </div>
                      )}
                      {row.notes && (
                        <p className="mt-1 text-[10px] italic text-amber-700 bg-amber-50 rounded px-1.5 py-0.5">
                          {row.notes}
                        </p>
                      )}
                    </li>
                  ))}
                </ul>
                <div className="mt-2 flex items-center justify-between gap-3">
                  {deals.some((d) => d.id === deal.id) && (
                    <button
                      type="button"
                      onClick={() => { onClose(); router.push(`/deals/${deal.id}?edit=${key}`) }}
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
                  <div className="flex items-start justify-between gap-3">
                    <p className="min-w-0 text-sm font-semibold text-zinc-900 truncate">{item!.name}</p>
                    {/* Same slot and type as a deal row's price, so rows line up. */}
                    <p className="shrink-0 text-sm font-semibold text-zinc-900 tabular-nums">
                      £{cartLinePrice(key, entry, menuItems).toFixed(2)}
                    </p>
                  </div>
                  <p className="text-xs text-zinc-400 mt-0.5">
                    {entry.qty > 1
                      ? `£${(cartLinePrice(key, entry, menuItems) / entry.qty).toFixed(2)} each`
                      : lineUnitPrice(item!, entry) > item!.price
                        ? `Includes £${(lineUnitPrice(item!, entry) - item!.price).toFixed(2)} extras`
                        : null}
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
          <div className="border-t border-zinc-200/80 bg-white px-6 py-5 space-y-3">
            <FulfillmentSwitch tone="light" />
            {(!storeOpen || mode === 'disabled') && (
              <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-center text-xs font-semibold text-red-700">
                {mode === 'disabled' ? ORDERING_PAUSED : 'Store is currently closed — orders disabled'}
              </div>
            )}
            {/* Mirrors /checkout: the subtotal is already net of the deal prices, so the
                saving reads as a badge rather than a second subtraction. */}
            <div className="flex justify-between text-sm text-zinc-500">
              <span>Subtotal</span><span className="font-semibold text-zinc-900 tabular-nums">£{pricing.total.toFixed(2)}</span>
            </div>
            {completed.map((d, i) => (
              <div key={`${d.deal_id}-${i}`} className="flex justify-between text-sm font-semibold text-emerald-700">
                <span className="truncate pr-2">Deal: {d.name}</span>
                <span className="shrink-0 tabular-nums">−£{d.savings.toFixed(2)}</span>
              </div>
            ))}
            {pricing.saving > 0 && (
              // Subtotal above is already net of the deal prices, so this is the one number
              // that says so. Printing the pre-discount total beside it read as if the
              // saving had then been charged on top.
              <div className="flex items-center justify-between gap-2 rounded-lg bg-emerald-50 px-3 py-2 text-sm font-semibold text-emerald-700">
                <span>You&apos;re saving <span className="tabular-nums">£{pricing.saving.toFixed(2)}</span> with deals</span>
              </div>
            )}
            <div className="flex justify-between border-t border-zinc-200/80 pt-3 text-sm font-bold text-zinc-900">
              <span>Total</span><span className="tabular-nums">£{total.toFixed(2)}</span>
            </div>
            <VatReceiptLines vat={vat} grossPence={Math.round(total * 100)} tone="muted" showNet={false} />
            <div className="flex justify-between text-xs text-zinc-500">
              <span>{fulfillment === 'pickup' ? 'Collection' : 'Delivery'}</span>
              <span className="tabular-nums">{fulfillment === 'pickup' ? 'Free' : 'calculated at checkout'}</span>
            </div>
            <button
              onClick={handleCheckout}
              disabled={!storeOpen || mode === 'disabled'}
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
