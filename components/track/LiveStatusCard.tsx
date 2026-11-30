'use client'

import Link from 'next/link'
import { AlertTriangle, CheckCircle2, ChefHat, Package, RefreshCw, Truck, XCircle } from 'lucide-react'
import { orderJourney, type JourneyStep, type StepState } from '@/lib/track/journey'
import { londonTime } from '@/lib/track/london-time'

const surface =
  'rounded-2xl border border-zinc-200 bg-white dark:border-white/10 dark:bg-zinc-900/60'

const STEP_ICONS: Record<string, typeof CheckCircle2> = {
  'Order received': CheckCircle2,
  'Order accepted': CheckCircle2,
  Accepted: CheckCircle2,
  'In the kitchen': ChefHat,
  'Out for delivery': Truck,
  'Ready for collection': Package,
  Delivered: CheckCircle2,
  Collected: CheckCircle2,
  'Order declined': XCircle,
}

const BADGE_CLASS: Record<string, string> = {
  awaiting: 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-brand-yellow',
  progress: 'border-brand-red/30 bg-brand-red/10 text-brand-red',
  complete: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400',
  declined: 'border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-400',
}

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
  /** When the kitchen accepted, so the card can show "Accepted 06:22". */
  acceptedAt?: string | null
}

/** The word under a waiting step, so the pulse always has something to explain. */
function stateWord(state: StepState, failed: boolean): string | null {
  if (failed) return 'Not accepted'
  if (state === 'next') return 'Waiting for the kitchen'
  if (state === 'current') return 'Now'
  return null
}

function StepRow({ step, isLast, driverName }: { step: JourneyStep; isLast: boolean; driverName: string | null }) {
  const Icon = STEP_ICONS[step.label] ?? CheckCircle2
  const word = stateWord(step.state, step.failed)
  const tone = step.failed
    ? 'bg-red-500 text-white'
    : step.done
      ? 'bg-brand-red text-white'
      : step.current
        ? 'bg-brand-red/15 text-brand-red ring-1 ring-brand-red/40'
        : 'bg-zinc-100 text-zinc-400 dark:bg-white/[0.06] dark:text-zinc-500'

  return (
    <li aria-current={step.current ? 'step' : undefined} className="flex gap-4">
      <div className="flex flex-col items-center">
        <span className={`relative z-10 flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition-colors ${tone}`}>
          {step.pulse && (
            <span
              aria-hidden="true"
              className="absolute inset-0 animate-ping rounded-full bg-brand-red/30 motion-reduce:animate-none"
            />
          )}
          {step.done ? (
            <CheckCircle2 size={16} aria-hidden="true" className="relative" />
          ) : step.failed ? (
            <XCircle size={16} aria-hidden="true" className="relative" />
          ) : (
            <Icon size={16} aria-hidden="true" className="relative" />
          )}
        </span>
        {!isLast && (
          <span
            aria-hidden="true"
            className={`my-1 min-h-[26px] w-px flex-1 ${step.failed ? 'bg-red-500/40' : step.done ? 'bg-brand-red/60' : 'bg-zinc-200 dark:bg-white/10'}`}
          />
        )}
      </div>

      <div className={`min-w-0 pt-1.5 ${isLast ? 'pb-0' : 'pb-5'}`}>
        <p
          className={`text-sm font-semibold leading-tight ${
            step.failed
              ? 'text-red-600 dark:text-red-400'
              : step.done || step.current
                ? 'text-brand-dark dark:text-white'
                : 'text-zinc-500 dark:text-zinc-500'
          }`}
        >
          {step.label}
        </p>
        {word && (
          <p className={`mt-1 inline-flex items-center gap-1.5 text-xs ${step.failed ? 'text-red-600 dark:text-red-400' : 'text-brand-red'}`}>
            {step.failed && <AlertTriangle size={12} aria-hidden="true" />}
            {word}
          </p>
        )}
        {step.current && step.label === 'Out for delivery' && driverName && (
          <p className="mt-1 flex items-center gap-1.5 text-xs text-zinc-600 dark:text-zinc-300">
            <Truck size={12} aria-hidden="true" />
            Driver: <span className="font-medium">{driverName}</span>
          </p>
        )}
      </div>
    </li>
  )
}

/**
 * Where the order is, as the customer needs to hear it.
 *
 * One model drives everything here — `orderJourney()` — so the headline, the badge and
 * the steps can never contradict each other, and /account reads the same model. A
 * declined order shows a two-step outcome and no upcoming delivery milestones at all.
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
  acceptedAt,
}: LiveStatusCardProps) {
  const journey = orderJourney({
    status,
    delivery_status,
    order_type,
    rejection_reason: rejectionReason ?? null,
    accepted_at: acceptedAt ?? null,
  })
  const pickup = order_type === 'pickup'
  const declined = journey.kind === 'declined'
  const toneKey = declined ? 'declined' : journey.kind === 'complete' ? 'complete' : journey.kind === 'awaiting' ? 'awaiting' : 'progress'

  // The acceptance time is what the customer wants once the kitchen has said yes; the
  // last refresh is only interesting while the order is still moving.
  const stamp = journey.acceptedAt ? new Date(journey.acceptedAt) : updatedAt
  const stampLabel = journey.acceptedAt ? 'Accepted' : 'Updated'

  return (
    <section
      className={`${surface} p-5 sm:p-6`}
      // Named so assistive tech (and a test) can address this card specifically.
      aria-label={journey.kind === 'declined' ? 'Order declined' : 'Live status'}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[11px] font-bold uppercase tracking-widest text-zinc-500 dark:text-zinc-400">Live status</p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold ${BADGE_CLASS[toneKey]}`}>
              {journey.kind === 'awaiting' && (
                <span aria-hidden="true" className="relative flex h-1.5 w-1.5">
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-amber-500 opacity-75 motion-reduce:animate-none" />
                  <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-amber-500" />
                </span>
              )}
              {journey.badge}
            </span>
          </div>
          <h2 id="live-status-heading" className="mt-2.5 text-lg font-semibold tracking-tight text-brand-dark dark:text-white sm:text-xl">
            {journey.headline}
          </h2>
          {journey.detail && (
            <p className="mt-1.5 max-w-prose text-sm text-pretty text-zinc-600 dark:text-zinc-400">
              {journey.detail}
            </p>
          )}
        </div>

        {stamp && (
          <button
            type="button"
            onClick={onRefresh}
            disabled={refreshing || journey.isTerminal}
            className="inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium text-zinc-500 transition-colors hover:bg-zinc-100 hover:text-brand-dark disabled:opacity-60 dark:text-zinc-400 dark:hover:bg-white/[0.06] dark:hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-red"
          >
            <RefreshCw size={13} aria-hidden="true" className={refreshing ? 'animate-spin motion-reduce:animate-none' : ''} />
            <span className="tabular-nums">
              {stampLabel} {londonTime(stamp)}
            </span>
          </button>
        )}
      </div>

      <ol className="mt-6" aria-label={`Order progress: ${journey.trail.find((s) => s.current)?.label ?? journey.badge}`}>
        {journey.trail.map((s, index) => (
          <StepRow
            key={s.label}
            step={s}
            isLast={index === journey.trail.length - 1}
            driverName={pickup ? null : driver_name}
          />
        ))}
      </ol>

      {declined && (
        <div className="mt-4 space-y-3">
          <div className="rounded-xl border border-red-500/25 bg-red-500/10 px-3.5 py-3">
            <p className="text-[11px] font-bold uppercase tracking-widest text-red-700 dark:text-red-400">
              {journey.reason ? 'Reason' : 'Reason not given'}
            </p>
            <p className={`mt-1 text-sm ${journey.reason ? 'font-medium text-red-800 dark:text-red-200' : 'text-red-700/80 dark:text-red-300/80'}`}>
              {journey.reason ?? journey.reasonFallback}
            </p>
          </div>
          {journey.paymentNote && (
            <p className="rounded-xl border border-white/10 bg-white/[0.03] px-3.5 py-3 text-sm text-zinc-700 dark:text-zinc-300">
              {journey.paymentNote}
            </p>
          )}
          {journey.recoveryHref && (
            <Link
              href={journey.recoveryHref}
              className="inline-flex min-h-[44px] items-center justify-center rounded-xl bg-brand-red px-5 text-sm font-semibold text-white transition-colors hover:bg-red-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-red"
            >
              {journey.recoveryLabel}
            </Link>
          )}
        </div>
      )}

      {journey.kind === 'complete' && (
        <p className="mt-4 rounded-xl border border-emerald-500/25 bg-emerald-500/10 px-3.5 py-3 text-center text-sm font-semibold text-emerald-700 dark:text-emerald-400">
          {pickup ? 'Collected. Thanks for visiting.' : 'Delivered. Enjoy your meal.'}
        </p>
      )}

      {delivery_status === 'failed' && !declined && (
        <p className="mt-4 rounded-xl border border-red-500/25 bg-red-500/10 px-3.5 py-3 text-sm text-red-700 dark:text-red-400">
          We could not complete this delivery. Call us and we will sort it out.
        </p>
      )}
    </section>
  )
}
