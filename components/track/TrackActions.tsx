'use client'

import Link from 'next/link'
import { Search, User } from 'lucide-react'
import { useEffect, useState } from 'react'
import { supabase } from '@/lib/supabase-browser'
import { AFTER_PAYMENT_PATH } from '@/lib/post-order-nav'

const primary =
  'inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-brand-red px-4 text-sm font-semibold text-white transition-colors hover:bg-red-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-red focus-visible:ring-offset-2 focus-visible:ring-offset-white dark:focus-visible:ring-offset-zinc-900 active:scale-[0.99]'

/**
 * What to do after looking at the order. "View in My Account" only appears for a
 * signed-in customer, because the account hub needs a session to show anything.
 */
export function TrackActions() {
  const [signedIn, setSignedIn] = useState(false)

  useEffect(() => {
    let active = true
    supabase.auth.getUser().then(({ data: { user } }) => {
      if (active) setSignedIn(Boolean(user))
    })
    return () => {
      active = false
    }
  }, [])

  return (
    <section className="rounded-2xl border border-zinc-200 bg-white p-5 dark:border-white/10 dark:bg-zinc-900/60" aria-label="Order actions">
      <Link href={AFTER_PAYMENT_PATH} className={`${primary} w-full`}>
        Order more deals
      </Link>

      <div className="mt-2.5 flex flex-col gap-1">
        {signedIn && (
          <Link
            href="/account?tab=active"
            className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg text-xs font-medium text-zinc-600 transition-colors hover:bg-zinc-100 hover:text-brand-dark dark:text-zinc-400 dark:hover:bg-white/[0.06] dark:hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-red"
          >
            <User size={13} aria-hidden="true" />
            View in My Account
          </Link>
        )}
        <Link
          href="/track"
          className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg text-xs font-medium text-zinc-500 transition-colors hover:bg-zinc-100 hover:text-brand-dark dark:text-zinc-500 dark:hover:bg-white/[0.06] dark:hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-red"
        >
          <Search size={13} aria-hidden="true" />
          Look up a different order
        </Link>
      </div>
    </section>
  )
}
