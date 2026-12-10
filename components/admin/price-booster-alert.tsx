'use client'

import { createContext, useContext, type ReactNode } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { Gauge } from 'lucide-react'

type Booster = { label: string; canManage: boolean } | null
const BoosterContext = createContext<Booster>(null)

/** Set once by app/admin/layout.tsx; null while no Price Booster is on. */
export function PriceBoosterProvider({ booster, children }: { booster: Booster; children: ReactNode }) {
  return <BoosterContext.Provider value={booster}>{children}</BoosterContext.Provider>
}

/**
 * Full-screen shells (`fixed inset-0`) cover the admin layout, so the layout's banner
 * would sit hidden behind them or, if raised, on top of their controls. They render
 * <PriceBoosterStrip /> inside their own flex column instead.
 */
const FULL_SCREEN = ['/admin/dispatch']

/** Shown at the top of every /admin page while a Price Booster is on. In normal flow: it pushes
 *  content down and never overlays a page's own sticky header or buttons. */
export default function PriceBoosterAlert() {
  const booster = useContext(BoosterContext)
  const path = usePathname()
  if (!booster || FULL_SCREEN.some((p) => path?.startsWith(p))) return null
  return (
    <div role="status" className="border-b border-amber-500/40 bg-amber-400 text-zinc-950">
      <div className="flex min-h-11 items-center gap-3 px-4 py-1.5 sm:px-6">
        <Gauge className="h-4 w-4 shrink-0" aria-hidden="true" />
        <p className="min-w-0 flex-1 text-sm font-semibold leading-snug">
          <span className="font-extrabold uppercase tracking-wide">Price Booster is ON</span>
          <span aria-hidden="true"> — </span>
          <span className="sr-only">: </span>
          {booster.label}
        </p>
        {booster.canManage && (
          <Link href="/admin/price-booster"
            className="inline-flex min-h-11 shrink-0 items-center rounded-lg bg-zinc-950 px-4 text-sm font-bold text-amber-300 hover:bg-zinc-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-950 focus-visible:ring-offset-2 focus-visible:ring-offset-amber-400">
            Manage
          </Link>
        )}
      </div>
    </div>
  )
}

/** Compact one-line version for full-screen shells: a flex-column child (shrink-0), never overlaid. */
export function PriceBoosterStrip() {
  const booster = useContext(BoosterContext)
  if (!booster) return null
  return (
    <div role="status" className="shrink-0 flex items-center gap-2 bg-amber-400 px-4 py-1.5 text-xs font-semibold text-zinc-950">
      <Gauge className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <p className="min-w-0 flex-1 truncate">
        <span className="font-extrabold uppercase tracking-wide">Price Booster ON</span>
        <span aria-hidden="true"> — </span>{booster.label}
      </p>
    </div>
  )
}
