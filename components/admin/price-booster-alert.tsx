import Link from 'next/link'
import { Gauge } from 'lucide-react'

/** Shown on every /admin page while any Price Booster is switched on. */
export default function PriceBoosterAlert({ label, canManage }: { label: string; canManage: boolean }) {
  return (
    <div role="status" className="sticky top-14 lg:top-0 z-20 border-b border-amber-500/40 bg-amber-400 text-zinc-950">
      <div className="flex min-h-11 items-center gap-3 px-4 py-2 sm:px-6">
        <Gauge className="h-4 w-4 shrink-0" aria-hidden="true" />
        <p className="min-w-0 flex-1 text-sm font-semibold leading-snug">
          <span className="font-extrabold uppercase tracking-wide">Price Booster is ON</span>
          <span aria-hidden="true"> — </span>
          <span className="sr-only">: </span>
          {label}
        </p>
        {canManage && (
          <Link href="/admin/price-booster"
            className="inline-flex min-h-11 shrink-0 items-center rounded-lg bg-zinc-950 px-4 text-sm font-bold text-amber-300 hover:bg-zinc-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-950 focus-visible:ring-offset-2 focus-visible:ring-offset-amber-400">
            Manage
          </Link>
        )}
      </div>
    </div>
  )
}
