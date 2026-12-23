'use client'

import { Bike, Store } from 'lucide-react'
import { lockedNotice, type OrderMode } from '@/lib/order-mode'
import { useFulfillment } from '@/lib/use-fulfillment'

const OPTIONS = [
  { id: 'delivery', label: 'Delivery', icon: Bike },
  { id: 'pickup', label: 'Collection', icon: Store },
] as const

const TONES = {
  dark: {
    track: 'bg-white/10', on: 'bg-white text-zinc-900', off: 'text-zinc-300 hover:text-white',
    notice: 'border-white/15 bg-white/10 text-white',
  },
  light: {
    track: 'bg-zinc-100', on: 'bg-zinc-900 text-white', off: 'text-zinc-600 hover:text-zinc-900',
    notice: 'border-zinc-200 bg-zinc-100 text-zinc-900',
  },
} as const

/** Says which single way of ordering is on, in place of the switch. */
export function LockedNotice({ mode, className }: { mode: OrderMode; className: string }) {
  const Icon = mode === 'collection_only' ? Store : Bike
  return (
    <p role="status" className={`flex min-h-11 items-center justify-center gap-2 rounded-xl border px-4 text-sm font-semibold ${className}`}>
      <Icon size={16} aria-hidden="true" /> {lockedNotice(mode)}
    </p>
  )
}

/** The choice in a strip under the site header, on the pages where customers pick food. */
export function FulfillmentBar() {
  const { mode } = useFulfillment()
  if (mode === 'disabled') return null
  return (
    <div className="border-b border-white/10 bg-[#171515] px-4 py-2">
      <div className="mx-auto max-w-sm"><FulfillmentSwitch tone="dark" /></div>
    </div>
  )
}

/** The Delivery / Collection choice. Nothing while ordering is paused: a banner says so instead. */
export function FulfillmentSwitch({ tone }: { tone: keyof typeof TONES }) {
  const { mode, fulfillment, setFulfillment } = useFulfillment()
  const t = TONES[tone]

  if (mode === 'disabled') return null
  // Holds the space, so the page does not jump when the settings arrive.
  if (mode === null) return <div aria-hidden="true" className={`h-[52px] w-full rounded-xl ${t.track}`} />
  if (mode !== 'both') return <LockedNotice mode={mode} className={`w-full ${t.notice}`} />

  return (
    <div role="radiogroup" aria-label="Delivery or collection" className={`grid w-full grid-cols-2 gap-1 rounded-xl p-1 ${t.track}`}>
      {OPTIONS.map(({ id, label, icon: Icon }) => (
        <button
          key={id}
          type="button"
          role="radio"
          aria-checked={fulfillment === id}
          onClick={() => setFulfillment(id)}
          className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-lg text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-red ${
            fulfillment === id ? t.on : t.off
          }`}
        >
          <Icon size={16} aria-hidden="true" /> {label}
        </button>
      ))}
    </div>
  )
}
