'use client'

import { useState } from 'react'
import { AlertTriangle, CheckCircle2, Loader2, LogOut, Shield } from 'lucide-react'

export function AccountSecurity({
  email,
  resetSent,
  resetLoading,
  onPasswordReset,
  closeError,
  closeLoading,
  onCloseAccount,
  onSignOut,
}: {
  email: string | null | undefined
  resetSent: boolean
  resetLoading: boolean
  onPasswordReset: () => void
  closeError: string | null
  closeLoading: boolean
  onCloseAccount: () => void
  onSignOut: () => void
}) {
  const [confirm, setConfirm] = useState(false)

  return (
    <div className="space-y-4">
      <section className="rounded-2xl border border-zinc-200 bg-white p-5 dark:border-white/10 dark:bg-zinc-900/60">
        <h3 className="text-sm font-semibold text-brand-dark dark:text-white">Sign-in email</h3>
        <p className="mt-0.5 truncate text-sm text-zinc-500 dark:text-zinc-400">{email}</p>
        <button
          type="button"
          onClick={onSignOut}
          className="mt-4 inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-zinc-200 px-4 text-xs font-semibold text-zinc-700 transition-colors hover:bg-zinc-50 dark:border-white/10 dark:text-zinc-300 dark:hover:bg-white/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-red"
        >
          <LogOut size={13} aria-hidden="true" />
          Sign out
        </button>
      </section>

      <section className="rounded-2xl border border-zinc-200 bg-white p-5 dark:border-white/10 dark:bg-zinc-900/60">
        <h3 className="flex items-center gap-2 text-sm font-semibold text-brand-dark dark:text-white">
          <Shield size={14} aria-hidden="true" />
          Password
        </h3>
        <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">We email a reset link to your inbox.</p>

        {resetSent ? (
          <p
            role="status"
            className="mt-4 flex items-center gap-2.5 rounded-lg border border-emerald-500/20 bg-emerald-500/10 px-3.5 py-2.5 text-sm text-emerald-700 dark:text-emerald-300"
          >
            <CheckCircle2 size={15} aria-hidden="true" className="shrink-0" />
            Reset email sent. Check your inbox.
          </p>
        ) : (
          <button
            type="button"
            onClick={onPasswordReset}
            disabled={resetLoading}
            className="mt-4 inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-zinc-100 px-4 text-xs font-semibold text-brand-dark transition-colors hover:bg-zinc-200 disabled:opacity-60 dark:bg-white/[0.07] dark:text-white dark:hover:bg-white/[0.12] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-red"
          >
            {resetLoading && <Loader2 size={13} className="animate-spin" aria-hidden="true" />}
            Send password reset email
          </button>
        )}
      </section>

      <section className="rounded-2xl border border-red-200 bg-red-50/60 p-5 dark:border-red-900/40 dark:bg-red-950/20">
        <h3 className="text-sm font-semibold text-red-700 dark:text-red-400">Close account</h3>
        <p className="mt-1 text-xs text-zinc-600 dark:text-zinc-400">
          Permanently deletes your account and anonymises your order history. This cannot be undone.
        </p>

        {closeError && (
          <p role="alert" className="mt-3 flex items-center gap-2 rounded-lg border border-red-500/20 bg-red-500/10 px-3 py-2 text-xs text-red-700 dark:text-red-300">
            <AlertTriangle size={13} aria-hidden="true" className="shrink-0" />
            {closeError}
          </p>
        )}

        {confirm ? (
          <div className="mt-4 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={onCloseAccount}
              disabled={closeLoading}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-red-600 px-4 text-xs font-semibold text-white transition-colors hover:bg-red-700 disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
            >
              {closeLoading && <Loader2 size={13} className="animate-spin" aria-hidden="true" />}
              Yes, permanently close
            </button>
            <button
              type="button"
              onClick={() => setConfirm(false)}
              className="inline-flex min-h-[40px] items-center rounded-xl border border-zinc-300 px-4 text-xs font-semibold text-zinc-700 dark:border-white/15 dark:text-zinc-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-red"
            >
              Keep my account
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setConfirm(true)}
            className="mt-4 inline-flex min-h-[40px] items-center rounded-xl border border-red-300 px-4 text-xs font-semibold text-red-700 transition-colors hover:bg-red-100 dark:border-red-900/60 dark:text-red-400 dark:hover:bg-red-950/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
          >
            Close my account
          </button>
        )}
      </section>
    </div>
  )
}
