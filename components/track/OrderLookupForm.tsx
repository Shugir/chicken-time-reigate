'use client'

import { Loader2, Search } from 'lucide-react'

const inputClass =
  'w-full rounded-xl border border-zinc-300 bg-zinc-50 px-3.5 py-3 text-sm text-brand-dark placeholder:text-zinc-500 ' +
  'transition-colors focus:border-brand-red focus:outline-none focus:ring-2 focus:ring-brand-red ' +
  'dark:border-white/10 dark:bg-black/30 dark:text-white'

export interface OrderLookupFormProps {
  orderId: string
  email: string
  onOrderIdChange: (value: string) => void
  onEmailChange: (value: string) => void
  onSubmit: (e: React.FormEvent) => void
  loading: boolean
  error: string | null
}

/** Order ID plus the email used at checkout. Both are required for a manual lookup. */
export function OrderLookupForm({
  orderId,
  email,
  onOrderIdChange,
  onEmailChange,
  onSubmit,
  loading,
  error,
}: OrderLookupFormProps) {
  const disabled = loading || !orderId.trim() || !email.trim()

  return (
    <section
      className="rounded-2xl border border-zinc-200 bg-white p-5 sm:p-6 dark:border-white/10 dark:bg-zinc-900/60"
      aria-labelledby="lookup-heading"
    >
      <h2 id="lookup-heading" className="text-base font-semibold tracking-tight text-brand-dark dark:text-white">
        Find your order
      </h2>
      <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
        Both come from your confirmation email. Open a tracking link from there and you can skip this.
      </p>

      <form onSubmit={onSubmit} className="mt-4 space-y-3">
        <div>
          <label htmlFor="order-id" className="mb-1.5 block text-xs font-medium text-zinc-600 dark:text-zinc-400">
            Order ID
          </label>
          <input
            id="order-id"
            type="text"
            value={orderId}
            onChange={(e) => onOrderIdChange(e.target.value)}
            placeholder="Paste your order ID"
            autoComplete="off"
            className={`${inputClass} tabular-nums`}
          />
        </div>

        <div>
          <label htmlFor="order-email" className="mb-1.5 block text-xs font-medium text-zinc-600 dark:text-zinc-400">
            Email address
          </label>
          <input
            id="order-email"
            type="email"
            value={email}
            onChange={(e) => onEmailChange(e.target.value)}
            placeholder="Email used at checkout"
            autoComplete="email"
            className={inputClass}
          />
        </div>

        {error && (
          <p role="alert" className="rounded-xl border border-red-500/25 bg-red-500/10 px-3 py-2.5 text-sm text-red-700 dark:text-red-400">
            {error}
          </p>
        )}

        <button
          type="submit"
          disabled={disabled}
          className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-brand-red px-4 text-sm font-semibold text-white transition-colors hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-red focus-visible:ring-offset-2 focus-visible:ring-offset-white dark:focus-visible:ring-offset-zinc-900"
        >
          {loading ? (
            <>
              <Loader2 size={16} aria-hidden="true" className="animate-spin motion-reduce:animate-none" />
              Searching…
            </>
          ) : (
            <>
              <Search size={16} aria-hidden="true" />
              Track order
            </>
          )}
        </button>
      </form>
    </section>
  )
}
