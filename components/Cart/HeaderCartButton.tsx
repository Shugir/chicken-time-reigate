'use client'

import { ShoppingCart } from 'lucide-react'

/** The header's cart button: always shown, with a count badge only when the cart has items. */
export function HeaderCartButton({ count, onClick }: { count: number; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      data-testid="header-cart"
      aria-label={count === 0 ? 'Open cart' : `Open cart, ${count} item${count > 1 ? 's' : ''}`}
      className="relative w-10 h-10 shrink-0 flex items-center justify-center rounded-lg text-white/80 hover:text-white hover:bg-white/10 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
    >
      <ShoppingCart size={20} aria-hidden="true" />
      {count > 0 && (
        <span
          aria-hidden="true"
          className="absolute top-0.5 right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-brand-red text-white text-[10px] font-bold tabular-nums leading-[18px] text-center"
        >
          {count > 99 ? '99+' : count}
        </span>
      )}
    </button>
  )
}
