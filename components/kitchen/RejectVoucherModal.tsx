'use client'

import { useState } from 'react'
import { X } from 'lucide-react'
import { ReinstateVoucherCheckbox } from '@/components/vouchers/ReinstateVoucherCheckbox'

/** Confirms rejecting an order that used a voucher. */
export function RejectVoucherModal({ orderRef, onKeep, onReject }: { orderRef: string; onKeep: () => void; onReject: (reinstate: boolean) => void }) {
  const [reinstate, setReinstate] = useState(true)
  return (
    <div role="dialog" aria-modal="true" aria-labelledby="reject-title" className="fixed inset-0 z-[300] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
      <div className="w-full max-w-sm rounded-2xl border border-white/15 bg-[#1a1a1a] p-6 shadow-2xl">
        <h2 id="reject-title" className="text-base font-black text-white">Reject order?</h2>
        <p className="mt-0.5 text-xs text-white/60">Order #{orderRef}</p>
        <p className="mb-5 mt-4 text-sm text-white/70">The payment hold is released. This order used a voucher.</p>
        <ReinstateVoucherCheckbox checked={reinstate} onChange={setReinstate} />
        <div className="flex gap-3">
          <button type="button" autoFocus onClick={onKeep} className="min-h-[44px] flex-1 rounded-xl border border-white/15 text-sm font-bold text-white/70 transition-colors hover:text-white">
            Keep
          </button>
          <button type="button" onClick={() => onReject(reinstate)} className="flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-red-600 text-sm font-black text-white transition-colors hover:bg-red-500">
            <X size={14} aria-hidden="true" />
            Reject order
          </button>
        </div>
      </div>
    </div>
  )
}
