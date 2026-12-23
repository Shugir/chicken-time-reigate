'use client'

import { Bike, CalendarClock, Store, Zap } from 'lucide-react'
import { LockedNotice } from '@/components/fulfillment/FulfillmentSwitch'
import { lockedNotice, type OrderMode } from '@/lib/order-mode'
import type { ScheduleSlot } from '@/lib/utils/schedule-utils'

export function FulfillmentCard({
  orderMode,
  fulfillmentMode,
  onFulfillmentChange,
  scheduleMode,
  onScheduleModeChange,
  scheduledFor,
  onScheduledForChange,
  scheduleSlots,
  storeClosed,
  storeClosedBanner,
}: {
  /** Null until the shop's settings arrive. */
  orderMode: OrderMode | null
  fulfillmentMode: 'delivery' | 'pickup'
  onFulfillmentChange: (mode: 'delivery' | 'pickup') => void
  scheduleMode: 'asap' | 'scheduled'
  onScheduleModeChange: (mode: 'asap' | 'scheduled') => void
  scheduledFor: string
  onScheduledForChange: (value: string) => void
  scheduleSlots: ScheduleSlot[]
  storeClosed: boolean
  storeClosedBanner: string | null
}) {
  return (
    <section
      aria-labelledby="fulfillment-heading"
      className="rounded-2xl border border-zinc-200 bg-white p-5 dark:border-white/10 dark:bg-[#171515]"
    >
      <h2 id="fulfillment-heading" className="text-sm font-semibold text-brand-dark dark:text-white">
        How and when
      </h2>

      {storeClosedBanner && (
        <p role="alert" className="mt-3 rounded-lg border border-amber-500/25 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-brand-yellow">
          {storeClosedBanner}
        </p>
      )}

      <div className="mt-3">
        <p className="mb-1.5 text-xs font-medium text-zinc-500 dark:text-zinc-400">Collection or delivery</p>
        {orderMode && lockedNotice(orderMode) ? (
          <LockedNotice mode={orderMode} className="border-zinc-200 bg-zinc-100 text-brand-dark dark:border-white/10 dark:bg-white/5 dark:text-white" />
        ) : (
          <div role="radiogroup" aria-label="Collection or delivery" className="grid grid-cols-2 gap-2">
            {([
              { id: 'delivery', label: 'Delivery', icon: Bike },
              { id: 'pickup', label: 'Collection', icon: Store },
            ] as const).map(({ id, label, icon: Icon }) => {
              const selected = fulfillmentMode === id
              return (
                <button
                  key={id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  disabled={orderMode === null || orderMode === 'disabled'}
                  onClick={() => onFulfillmentChange(id)}
                  className={`inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-red disabled:opacity-50 ${
                    selected
                      ? 'border-brand-red bg-brand-red/10 text-brand-red dark:text-red-400'
                      : 'border-zinc-200 text-zinc-600 hover:border-zinc-300 dark:border-white/10 dark:text-zinc-300 dark:hover:border-white/20'
                  }`}
                >
                  <Icon size={15} aria-hidden="true" />
                  {label}
                </button>
              )
            })}
          </div>
        )}
      </div>

      <div className="mt-4">
        <p className="mb-1.5 text-xs font-medium text-zinc-500 dark:text-zinc-400">Timing</p>
        <div role="radiogroup" aria-label="Timing" className="grid grid-cols-2 gap-2">
          {([
            { id: 'asap', label: 'As soon as possible', icon: Zap },
            { id: 'scheduled', label: 'Schedule for later', icon: CalendarClock },
          ] as const).map(({ id, label, icon: Icon }) => {
            const selected = scheduleMode === id
            return (
              <button
                key={id}
                type="button"
                role="radio"
                aria-checked={selected}
                disabled={id === 'scheduled' && storeClosed}
                onClick={() => onScheduleModeChange(id)}
                className={`inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border px-2 text-center text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-red disabled:opacity-50 ${
                  selected
                    ? 'border-brand-red bg-brand-red/10 text-brand-red dark:text-red-400'
                    : 'border-zinc-200 text-zinc-600 hover:border-zinc-300 dark:border-white/10 dark:text-zinc-300 dark:hover:border-white/20'
                }`}
              >
                <Icon size={14} aria-hidden="true" />
                {label}
              </button>
            )
          })}
        </div>

        {scheduleMode === 'scheduled' && (
          <div className="mt-3">
            <label htmlFor="scheduled-for" className="mb-1.5 block text-xs font-medium text-zinc-500 dark:text-zinc-400">
              Choose a time
            </label>
            {scheduleSlots.length === 0 ? (
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                No collection times left today. Try again tomorrow.
              </p>
            ) : (
              <select
                id="scheduled-for"
                value={scheduledFor}
                onChange={(e) => onScheduledForChange(e.target.value)}
                className="min-h-[44px] w-full rounded-xl border border-zinc-300 bg-zinc-50 px-3.5 text-sm text-brand-dark focus:border-brand-red focus:outline-none focus:ring-2 focus:ring-brand-red dark:border-white/10 dark:bg-black/30 dark:text-white"
              >
                {scheduleSlots.map((slot) => (
                  <option key={slot.value} value={slot.value}>
                    {slot.label}
                  </option>
                ))}
              </select>
            )}
          </div>
        )}
      </div>
    </section>
  )
}
