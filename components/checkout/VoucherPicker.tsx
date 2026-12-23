'use client'

import { useEffect, useRef, useState } from 'react'
import { X } from 'lucide-react'
import { Skeleton } from '@/components/account/ui'
import type { PickerVoucher } from '@/lib/vouchers/wallet-server'

/** The customer's own vouchers judged against this basket and the ones already on it. Mounted only while it is open. */
export function VoucherPicker({ basket, onPick, onClose }: { basket: string; onPick: (code: string) => void; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [vouchers, setVouchers] = useState<PickerVoucher[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    dialog.current?.showModal()
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    fetch('/api/vouchers/eligible', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: basket, signal: controller.signal,
    })
      .then(async (res) => {
        const data = await res.json()
        if (res.ok) setVouchers(data.vouchers as PickerVoucher[])
        else setError(data.error ?? 'Could not load your vouchers.')
      })
      .catch(() => { if (!controller.signal.aborted) setError('Could not load your vouchers. Please try again.') })
    return () => controller.abort()
  }, [basket])

  return (
    <dialog
      ref={dialog}
      aria-labelledby="voucher-picker-title"
      onClose={onClose}
      onClick={(e) => { if (e.target === dialog.current) dialog.current?.close() }}
      className="m-auto w-[calc(100%-2rem)] max-w-md rounded-2xl border border-zinc-200 bg-white p-0 text-brand-dark shadow-2xl backdrop:bg-black/70 dark:border-white/10 dark:bg-[#171515] dark:text-white"
    >
      <div className="flex items-center justify-between border-b border-zinc-200 px-4 py-2 dark:border-white/10">
        <h2 id="voucher-picker-title" className="text-sm font-semibold">My vouchers</h2>
        <button
          type="button"
          onClick={() => dialog.current?.close()}
          aria-label="Close"
          className="inline-flex h-11 w-11 items-center justify-center rounded-lg text-zinc-500 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-white/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-red"
        >
          <X size={16} aria-hidden="true" />
        </button>
      </div>

      <div className="max-h-[60vh] overflow-y-auto p-4">
        {error && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{error}</p>}
        {!error && !vouchers && <div className="space-y-2"><Skeleton className="h-16" /><Skeleton className="h-16" /></div>}
        {vouchers?.length === 0 && <p className="text-sm text-zinc-500 dark:text-zinc-400">You have no more vouchers to use right now.</p>}
        <ul className="space-y-2">
          {vouchers?.map((v) => (
            <li key={v.code} className="flex items-center justify-between gap-3 rounded-xl border border-zinc-200 p-3 dark:border-white/10">
              <div className="min-w-0">
                <p className={`text-sm font-semibold ${v.eligible ? '' : 'text-zinc-500 dark:text-zinc-400'}`}>{v.title}</p>
                <p className={`mt-0.5 text-xs tabular-nums ${v.eligible ? 'text-emerald-700 dark:text-emerald-400' : 'text-zinc-600 dark:text-zinc-300'}`}>
                  {v.eligible ? `Saves £${(v.discountPence / 100).toFixed(2)} on this order` : v.error}
                </p>
              </div>
              {v.eligible && (
                <button
                  type="button"
                  onClick={() => { onPick(v.code); dialog.current?.close() }}
                  aria-label={`Use ${v.title}`}
                  className="inline-flex min-h-[44px] shrink-0 items-center rounded-xl bg-brand-red px-4 text-sm font-semibold text-white transition-colors hover:bg-red-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-red focus-visible:ring-offset-2 dark:focus-visible:ring-offset-[#171515]"
                >
                  Use
                </button>
              )}
            </li>
          ))}
        </ul>
      </div>
    </dialog>
  )
}
