'use client'

import { ShoppingCart } from 'lucide-react'

/** Floating cart button pinned to the bottom of the page. `lifted` clears a bottom action bar. */
export function CartPill({ count, total, onClick, lifted = false }: {
  count: number
  total: number
  onClick: () => void
  /** Raise the pill above a fixed bottom bar (the deal builder's Add button). */
  lifted?: boolean
}) {
  return (
    <div className={`fixed left-1/2 -translate-x-1/2 z-40 ${lifted ? 'bottom-[calc(7rem+env(safe-area-inset-bottom))] lg:bottom-6' : 'bottom-6'}`}>
      <button
        onClick={onClick}
        aria-label={count === 0 ? 'Open cart' : `Open cart, ${count} item${count > 1 ? 's' : ''}`}
        className="cart-pill-animate flex items-center gap-3 bg-brand-red text-white font-semibold px-6 py-3.5 rounded-full shadow-xl hover:bg-red-700 transition-colors text-sm border-[3px] border-black focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
      >
        <div className="relative">
          <ShoppingCart size={19} aria-hidden="true" />
          {count > 0 && (
            <span className="absolute -top-2 -right-2 bg-black text-white text-[10px] font-bold w-4 h-4 rounded-full flex items-center justify-center">
              {count}
            </span>
          )}
        </div>
        {count === 0
          ? 'Cart'
          : <><span>{count} item{count > 1 ? 's' : ''}</span><span className="bg-white/15 px-2 py-0.5 rounded-full text-xs">£{total.toFixed(2)}</span></>}
      </button>
    </div>
  )
}
