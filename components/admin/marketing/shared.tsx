'use client'

import { useState } from 'react'
import { Check, Loader2, X } from 'lucide-react'
import type { MarketingSettings } from '@/lib/marketing-settings'

export type SaveState = 'idle' | 'saving' | 'saved' | 'error'

/** Shared PATCH call for the three marketing tabs. Returns the refreshed row. */
export async function patchMarketing(
  body: Record<string, unknown>,
): Promise<MarketingSettings> {
  const res = await fetch('/api/admin/marketing', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const json = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(json?.error || 'Save failed')
  return json as MarketingSettings
}

/** Small inline save indicator used next to every section heading. */
export function SaveBadge({ state, error }: { state: SaveState; error?: string | null }) {
  if (state === 'idle') return null
  if (state === 'saving') {
    return (
      <span role="status" className="inline-flex items-center gap-1.5 text-xs text-zinc-400">
        <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
        <span>Saving</span>
      </span>
    )
  }
  if (state === 'saved') {
    return (
      <span role="status" className="inline-flex items-center gap-1.5 text-xs text-emerald-400">
        <Check className="w-3.5 h-3.5" aria-hidden="true" />
        <span>Saved</span>
      </span>
    )
  }
  return (
    <span role="alert" className="inline-flex items-center gap-1.5 text-xs text-red-400">
      <X className="w-3.5 h-3.5" aria-hidden="true" />
      <span>{error || 'Save failed'}</span>
    </span>
  )
}

export function Field({
  label,
  hint,
  children,
}: {
  label: string
  hint?: string
  children: React.ReactNode
}) {
  return (
    <label className="block">
      <span className="block text-sm font-semibold text-zinc-200 mb-1.5">{label}</span>
      {children}
      {hint && <span className="block text-xs text-zinc-500 mt-1.5">{hint}</span>}
    </label>
  )
}

export const inputClass =
  'w-full min-h-[44px] rounded-xl bg-zinc-900 border border-zinc-700 px-3.5 py-2.5 text-sm text-white placeholder:text-zinc-600 focus:border-brand-red focus:outline-none focus:ring-1 focus:ring-brand-red'

export const textareaClass =
  'w-full rounded-xl bg-zinc-900 border border-zinc-700 px-3.5 py-2.5 text-sm text-white placeholder:text-zinc-600 focus:border-brand-red focus:outline-none focus:ring-1 focus:ring-brand-red'

export function Card({
  title,
  description,
  state,
  error,
  children,
}: {
  title: string
  description?: string
  state?: SaveState
  error?: string | null
  children: React.ReactNode
}) {
  return (
    <section className="rounded-2xl border border-zinc-800 bg-zinc-900 p-6 space-y-5">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h2 className="text-base font-bold text-white">{title}</h2>
          {description && <p className="text-sm text-zinc-500 mt-0.5">{description}</p>}
        </div>
        {state && <SaveBadge state={state} error={error} />}
      </div>
      {children}
    </section>
  )
}

/** Wraps the boilerplate of "run this patch, show saved/failed". */
export function useSaveState() {
  const [state, setState] = useState<SaveState>('idle')
  const [error, setError] = useState<string | null>(null)

  const run = async (body: Record<string, unknown>) => {
    setState('saving')
    setError(null)
    try {
      const next = await patchMarketing(body)
      setState('saved')
      return next
    } catch (e) {
      setState('error')
      setError(e instanceof Error ? e.message : 'Save failed')
      return null
    }
  }

  return { state, error, run }
}
