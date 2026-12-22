'use client'

import { useCallback, useEffect, useState } from 'react'
import { supabase } from '@/lib/supabase-browser'
import { SaveBadge, Skeleton, surface } from './ui'

/** Voucher emails on or off. Saves as soon as it is switched, and shows only what was saved. */
export function MarketingPreference({ userId }: { userId: string }) {
  const [optIn, setOptIn] = useState<boolean | null>(null)
  const [state, setState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle')
  const [error, setError] = useState<string | null>(null)
  const [loadFailed, setLoadFailed] = useState(false)

  const load = useCallback(async () => {
    // No row means they never opted in.
    const { data, error: failed } = await supabase
      .from('customer_marketing_preferences').select('marketing_email_opt_in').eq('user_id', userId).maybeSingle()
    setLoadFailed(!!failed)
    if (!failed) setOptIn(data?.marketing_email_opt_in ?? false)
  }, [userId])
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- first load; state is set after the request
    void load()
  }, [load])

  async function toggle() {
    const next = !optIn
    setState('saving')
    const res = await fetch('/api/account/marketing', {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ optIn: next }),
    }).catch(() => null)
    if (res?.ok) {
      setOptIn(next)
      setState('saved')
      return
    }
    const body = await res?.json().catch(() => null)
    setError(body?.error ?? 'Could not save that. Check your connection and try again.')
    setState('error')
  }

  return (
    <section aria-labelledby="marketing-title" className={`${surface} mb-4 p-5`}>
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h3 id="marketing-title" className="text-sm font-semibold text-brand-dark dark:text-white">Voucher emails</h3>
          <p id="marketing-hint" className="mt-0.5 text-xs text-zinc-600 dark:text-zinc-400">
            Exclusive voucher codes and savings booklets by email. Emails about your orders are always sent.
          </p>
        </div>
        {optIn === null ? !loadFailed && <Skeleton className="h-7 w-12 shrink-0" /> : (
          <button
            type="button" role="switch" aria-checked={optIn} aria-labelledby="marketing-title" aria-describedby="marketing-hint"
            onClick={() => void toggle()} disabled={state === 'saving'}
            className="-m-2 flex h-11 w-16 shrink-0 items-center justify-center rounded-xl disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-red"
          >
            <span className={`flex h-7 w-12 items-center rounded-full p-1 transition-colors ${optIn ? 'bg-brand-red' : 'bg-zinc-500'}`}>
              <span className={`h-5 w-5 rounded-full bg-white transition-transform motion-reduce:transition-none ${optIn ? 'translate-x-5' : ''}`} />
            </span>
          </button>
        )}
      </div>
      <div className="mt-3 flex min-h-5 items-center gap-3 text-xs text-zinc-600 dark:text-zinc-400">
        {loadFailed
          ? <p role="alert">Could not load this setting. <button type="button" onClick={() => void load()} className="min-h-6 font-semibold underline">Try again</button></p>
          : optIn !== null && <span>{optIn ? 'On. We will email you vouchers.' : 'Off. We will not email you vouchers.'}</span>}
        <SaveBadge state={state} error={error} />
      </div>
    </section>
  )
}
