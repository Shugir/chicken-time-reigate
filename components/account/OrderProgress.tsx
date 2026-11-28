'use client'

import { CheckCircle2, Clock, Package, Truck } from 'lucide-react'
import { PROGRESS_STEPS, trackingStep, isLiveStatus, type TrackableOrder } from '@/lib/account/order-progress'

const STEP_ICONS = [Package, Clock, Truck, CheckCircle2]

/**
 * Four-step tracker. Completed steps are solid crimson, the step the order is on
 * carries a pulse, and `aria-current="step"` names it for screen readers.
 */
export function OrderProgress({ order }: { order: TrackableOrder }) {
  const step = trackingStep(order)
  const live = isLiveStatus(order)
  const currentLabel = PROGRESS_STEPS[step]

  return (
    <ol className="flex items-start" aria-label={`Order progress: ${currentLabel}`}>
      {PROGRESS_STEPS.map((label, index) => {
        const done = index <= step
        const isCurrent = index === step
        const Icon = STEP_ICONS[index]
        return (
          <li
            key={label}
            className="flex flex-1 items-center last:flex-none"
            aria-current={isCurrent ? 'step' : undefined}
          >
            <div className="flex flex-col items-center gap-1.5">
              <span
                className={`relative flex h-7 w-7 items-center justify-center rounded-full transition-colors ${
                  done
                    ? 'bg-brand-red text-white'
                    : 'bg-zinc-200 text-zinc-500 dark:bg-white/[0.07] dark:text-zinc-500'
                }`}
              >
                {isCurrent && live && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-0 animate-ping rounded-full bg-brand-red/40 motion-reduce:animate-none"
                  />
                )}
                <Icon size={13} aria-hidden="true" className="relative" />
              </span>
              <span
                className={`text-[10px] leading-tight ${
                  done
                    ? 'font-semibold text-brand-dark dark:text-white'
                    : 'text-zinc-500 dark:text-zinc-500'
                }`}
              >
                {label}
              </span>
            </div>
            {index < PROGRESS_STEPS.length - 1 && (
              <span
                aria-hidden="true"
                className={`mx-1 mb-5 h-px flex-1 ${index < step ? 'bg-brand-red' : 'bg-zinc-200 dark:bg-white/10'}`}
              />
            )}
          </li>
        )
      })}
    </ol>
  )
}
