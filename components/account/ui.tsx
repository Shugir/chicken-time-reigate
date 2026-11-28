import type { ReactNode } from 'react'

/**
 * Shared surfaces for the account hub. Dark is the resting state: the rest of
 * the storefront header is dark, so a white page under it reads as a different
 * site. Light mode keeps the same structure with zinc surfaces.
 */

export const surface =
  'rounded-2xl bg-white dark:bg-zinc-900/60 border border-zinc-200 dark:border-white/10'

export const inputClass =
  'w-full rounded-xl bg-zinc-50 dark:bg-black/30 border border-zinc-300 dark:border-white/10 px-3.5 py-2.5 text-sm ' +
  'text-brand-dark dark:text-white placeholder:text-zinc-500 ' +
  'focus:outline-none focus:ring-2 focus:ring-brand-red focus:border-brand-red transition-colors'

export const labelClass = 'block text-xs font-medium text-zinc-600 dark:text-zinc-400 mb-1.5'

export function Skeleton({ className }: { className?: string }) {
  return <div className={`animate-pulse rounded-xl bg-zinc-200 dark:bg-white/[0.06] ${className ?? ''}`} />
}

/** One empty state per tab: what is missing, then the single next action. */
export function EmptyState({
  icon,
  title,
  body,
  action,
}: {
  icon: ReactNode
  title: string
  body: string
  action?: ReactNode
}) {
  return (
    <div className={`${surface} flex flex-col items-center px-6 py-14 text-center`}>
      <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-zinc-100 text-zinc-400 dark:bg-white/5 dark:text-zinc-500">
        {icon}
      </div>
      <p className="text-sm font-semibold text-brand-dark dark:text-white">{title}</p>
      <p className="mt-1 max-w-xs text-sm text-zinc-500 dark:text-zinc-400 text-pretty">{body}</p>
      {action && <div className="mt-5">{action}</div>}
    </div>
  )
}

/** Inline save state used beside every section heading. */
export function SaveBadge({ state, error }: { state: 'idle' | 'saving' | 'saved' | 'error'; error?: string | null }) {
  if (state === 'idle') return null
  if (state === 'saving') {
    return (
      <span role="status" className="text-xs text-zinc-500 dark:text-zinc-400">
        <span>Saving</span>
      </span>
    )
  }
  if (state === 'saved') {
    return (
      <span role="status" className="text-xs font-medium text-emerald-600 dark:text-emerald-400">
        <span>Saved</span>
      </span>
    )
  }
  return (
    <span role="alert" className="text-xs font-medium text-red-600 dark:text-red-400">
      <span>{error || 'Save failed'}</span>
    </span>
  )
}

export function SectionHeading({ children }: { children: ReactNode }) {
  return (
    <h2 className="text-base font-semibold tracking-tight text-brand-dark dark:text-white">{children}</h2>
  )
}

/** Hairline rule under a hero metric. Used instead of a card border. */
export function Hairline() {
  return <div className="h-px w-full bg-gradient-to-r from-zinc-300 via-zinc-300 to-transparent dark:from-white/20 dark:via-white/10 dark:to-transparent" />
}
