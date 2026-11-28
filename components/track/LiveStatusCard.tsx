'use client'

import { AlertTriangle, CheckCircle2, RefreshCw, Truck } from 'lucide-react'
import { isLiveStatus, statusLabel } from '@/lib/account/order-progress'
import { trackSteps, trackStepIndex } from '@/lib/track/steps'
import { londonTime } from '@/lib/track/london-time'

const surface =
  'rounded-2xl border border-zinc-200 bg-white dark:border-white/10 dark:bg-zinc-900/60'

export interface LiveStatusCardProps {
  status: string
  delivery_status: string | null
  order_type: string | null
  driver_name: string | null
  updatedAt: Date | null
  refreshing: boolean
  onRefresh: () => void
  /** Why the shop declined the order; only meaningful once it has been rejected. */
  rejectionReason?: string | null
}

/**
 * Where the order is, as four explicit steps. The index comes from the shared
 * `trackingStep()` rule so a `ready` order sits on step 2 here exactly as it does
 * in /account; only the words change for collection.
 */
export function LiveStatusCard({
  status,
  delivery_status,
  order_type,
  driver_name,
  updatedAt,
  refreshing,
  onRefresh,
  rejectionReason,
}: LiveStatusCardProps) {
  const pickup = order_type === 'pickup'
  const steps = trackSteps(order_type)
  const current = trackStepIndex({ status, delivery_status })
  const live = isLiveStatus({ status, delivery_status })
  // A rejection is not a failed delivery: the hold was released and no food was
  // made, so the customer is told that plainly instead of "something went wrong".
  const rejected = status === 'cancelled' && delivery_status !== 'out_for_delivery'
  const failed = delivery_status === 'failed'
  const arrived = !live && !failed && !rejected
  const activeStep = steps[current]

  return (
    <section className={`${surface} p-5 sm:p-6`} aria-labelledby="live-status-heading">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id="live-status-heading" className="text-base font-semibold tracking-tight text-brand-dark dark:text-white">
            Live status
          </h2>
          <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
            {rejected
              ? 'We could not accept this order, so no food was made.'
              : failed
                ? 'Something went wrong with this delivery.'
                : arrived
                  ? pickup
                    ? 'This order has been collected.'
                    : 'This order has been delivered.'
                  : pickup
                    ? 'We update this as your food is made, so you know when to come in.'
                    : 'We update this as your food is made and sent out.'}
          </p>
        </div>

        <button
          type="button"
          onClick={onRefresh}
          disabled={refreshing}
          className="inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium text-zinc-500 transition-colors hover:bg-zinc-100 hover:text-brand-dark disabled:opacity-60 dark:text-zinc-400 dark:hover:bg-white/[0.06] dark:hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-red"
        >
          <RefreshCw size={13} aria-hidden="true" className={refreshing ? 'animate-spin motion-reduce:animate-none' : ''} />
          {updatedAt ? (
            <span className="tabular-nums">Updated {londonTime(updatedAt)}</span>
          ) : (
            'Refresh'
          )}
        </button>
      </div>

      <ol className="mt-6" aria-label={`Order progress: ${activeStep.label}`}>
        {steps.map((step, index) => {
          const done = index < current
          const isCurrent = index === current
          const Icon = step.icon
          const isLast = index === steps.length - 1
          const showDriver = isCurrent && !pickup && index === 2 && Boolean(driver_name)

          return (
            <li key={step.label} aria-current={isCurrent ? 'step' : undefined} className="flex gap-4">
              <div className="flex flex-col items-center">
                <span
                  className={`relative z-10 flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition-colors ${
                    done
                      ? 'bg-brand-red text-white'
                      : isCurrent
                        ? failed || rejected
                          ? 'bg-red-500 text-white'
                          : 'bg-brand-red/15 text-brand-red ring-1 ring-brand-red/40'
                        : 'bg-zinc-100 text-zinc-400 dark:bg-white/[0.06] dark:text-zinc-500'
                  }`}
                >
                  {isCurrent && live && (
                    <span
                      aria-hidden="true"
                      className="absolute inset-0 animate-ping rounded-full bg-brand-red/30 motion-reduce:animate-none"
                    />
                  )}
                  {done ? (
                    <CheckCircle2 size={16} aria-hidden="true" className="relative" />
                  ) : (
                    <Icon size={16} aria-hidden="true" className="relative" />
                  )}
                </span>
                {!isLast && (
                  <span
                    aria-hidden="true"
                    className={`my-1 min-h-[26px] w-px flex-1 ${done ? 'bg-brand-red/60' : 'bg-zinc-200 dark:bg-white/10'}`}
                  />
                )}
              </div>

              <div className={`min-w-0 pt-1.5 ${isLast ? 'pb-0' : 'pb-5'}`}>
                <p
                  className={`text-sm font-semibold leading-tight ${
                    done || isCurrent
                      ? 'text-brand-dark dark:text-white'
                      : 'text-zinc-500 dark:text-zinc-500'
                  }`}
                >
                  {step.label}
                </p>
                {isCurrent && (
                  <div className="mt-1 space-y-1">
                    <p
                      className={`inline-flex items-center gap-1.5 text-xs ${
                        failed || rejected ? 'text-red-600 dark:text-red-400' : 'text-brand-red'
                      }`}
                    >
                      {failed ? <AlertTriangle size={12} aria-hidden="true" /> : null}
                      {failed ? 'Delivery failed' : statusLabel({ status, delivery_status })}
                    </p>
                    {showDriver && (
                      <p className="flex items-center gap-1.5 text-xs text-zinc-600 dark:text-zinc-300">
                        <Truck size={12} aria-hidden="true" />
                        Driver: <span className="font-medium">{driver_name}</span>
                      </p>
                    )}
                  </div>
                )}
              </div>
            </li>
          )
        })}
      </ol>

      {arrived && (
        <p className="mt-4 rounded-xl border border-emerald-500/25 bg-emerald-500/10 px-3.5 py-3 text-center text-sm font-semibold text-emerald-700 dark:text-emerald-400">
          {pickup ? 'Collected. Thanks for visiting.' : 'Delivered. Enjoy your meal.'}
        </p>
      )}

      {rejected && (
        <p className="mt-4 rounded-xl border border-red-500/25 bg-red-500/10 px-3.5 py-3 text-sm text-red-700 dark:text-red-400">
          <span className="font-semibold">Order not accepted.</span>{' '}
          {rejectionReason ? `Reason: ${rejectionReason}. ` : ''}
          Any card authorisation has been released, so you have not been charged. Call us if you would like to reorder.
        </p>
      )}

      {failed && (
        <p className="mt-4 rounded-xl border border-red-500/25 bg-red-500/10 px-3.5 py-3 text-sm text-red-700 dark:text-red-400">
          We could not complete this delivery. Call us and we will sort it out.
        </p>
      )}
    </section>
  )
}
