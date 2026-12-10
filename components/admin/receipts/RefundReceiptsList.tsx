'use client'

import { Printer } from 'lucide-react'
import { REFUND_TYPE_LABELS, gbp, londonDateTime } from '@/lib/refunds/refund-receipt'
import type { AdminReceiptRefund } from './types'

/** Completed refunds as receipt rows: unmistakably REFUND, amount shown as money out. */
export function RefundReceiptsList({
  refunds, onOpen, onPrint, heading,
}: {
  refunds: AdminReceiptRefund[]
  onOpen: (r: AdminReceiptRefund) => void
  onPrint: (r: AdminReceiptRefund) => void
  heading?: string
}) {
  if (refunds.length === 0) {
    return heading ? null : (
      <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-12 text-center">
        <p className="text-zinc-500 text-sm">No refund receipts found</p>
        <p className="text-zinc-600 text-xs mt-1">Try adjusting your filters</p>
      </div>
    )
  }
  return (
    <section aria-label={heading ?? 'Refund receipts'} className="bg-zinc-900 border border-red-900/40 rounded-2xl overflow-hidden" data-refund-receipts>
      {heading && (
        <div className="px-6 py-2.5 bg-zinc-950/60 border-b border-zinc-800 text-[10px] font-bold uppercase tracking-widest text-red-300">
          {heading} · {refunds.length}
        </div>
      )}
      <ul>
        {refunds.map((r) => (
          <li key={r.id} className="flex items-center gap-3 px-4 sm:px-6 py-2.5 border-b border-zinc-800/50 last:border-0 hover:bg-zinc-800/30">
            <button type="button" onClick={() => onOpen(r)} className="flex-1 min-w-0 flex flex-wrap items-center gap-x-3 gap-y-1 text-left min-h-11">
              <span className="text-[10px] font-black tracking-widest px-2 py-0.5 rounded-md bg-red-500/20 text-red-300 border border-red-500/40">REFUND</span>
              <span className="text-xs font-bold text-brand-red tabular-nums">{r.order_ref}</span>
              <span className="text-xs text-zinc-200 truncate max-w-[12rem]">{r.customer_name ?? '—'}</span>
              <span className="text-[11px] text-zinc-500">{REFUND_TYPE_LABELS[r.refund_type]} · {r.reason}</span>
              <span className="text-[11px] text-zinc-600 tabular-nums">{londonDateTime(r.created_at)}</span>
            </button>
            <span className="text-sm font-bold text-red-400 tabular-nums whitespace-nowrap">−{gbp(r.amount_pence)}</span>
            <button
              type="button"
              onClick={() => onPrint(r)}
              title="Print refund receipt"
              aria-label={`Print refund receipt for ${r.order_ref}`}
              className="w-11 h-11 shrink-0 rounded-lg flex items-center justify-center text-zinc-500 hover:text-zinc-200 hover:bg-zinc-700"
            >
              <Printer className="w-4 h-4" />
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}
