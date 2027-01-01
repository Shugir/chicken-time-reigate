'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { Loader2, Printer, X } from 'lucide-react'
import { PrintPortal, usePrintOnce } from '@/components/admin/receipts/PrintPortal'
import { useEpsonPrinter } from '@/components/ops/EpsonPrinter'
import { refundSlip } from '@/lib/escpos'
import { getPrinterWidth } from '@/lib/ops/printer-setting'
import { claimRefundSlips } from '@/lib/refunds/claim-slips'
import { gbp, londonDateTime, type RefundReceiptData } from '@/lib/refunds/refund-receipt'

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="flex justify-between gap-2 mb-0.5">
      <span>{label}</span>
      <span className={`text-right tabular-nums break-all ${strong ? 'font-black' : ''}`}>{value}</span>
    </div>
  )
}

/** The 80mm slip. `print` renders the hidden print copy; otherwise an on-screen preview. */
export function RefundReceiptSlip({ data, print = false }: { data: RefundReceiptData; print?: boolean }) {
  return (
    <div
      data-refund-receipt
      className={`${print ? 'receipt-print hidden print:block' : 'rounded-lg shadow-lg'} w-[80mm] max-w-full text-black bg-white font-mono text-xs p-3`}
    >
      <div className="text-center mb-2">
        <p className="font-black text-sm tracking-widest uppercase">{data.storeName}</p>
        {data.storeAddress && <p className="text-xs mt-1 whitespace-pre-line">{data.storeAddress}</p>}
        {data.storePhone && <p className="text-xs">{data.storePhone}</p>}
        {data.vat?.numberLine && <p className="text-xs">{data.vat.numberLine}</p>}
      </div>
      <div className="text-center border-y-2 border-black py-1.5 my-2">
        <p className="font-black text-base tracking-widest">REFUND RECEIPT</p>
      </div>
      <Row label="Order" value={data.orderRef} strong />
      <Row label="Refund ID" value={data.stripeRefundId ?? '—'} />
      <Row label="Date" value={londonDateTime(data.refundedAt)} />
      {data.customerName && <Row label="Customer" value={data.customerName} />}
      {data.customerContact && <Row label="Contact" value={data.customerContact} />}
      <div className="border-t border-dashed border-black my-2" />
      <Row label="Type" value={data.typeLabel} strong />
      {data.items.length > 0 && (
        <div className="my-1">
          {data.items.map((it, i) => (
            <div key={i} className="flex gap-2"><span className="tabular-nums">{it.quantity}x</span><span>{it.name}</span></div>
          ))}
        </div>
      )}
      <Row label="Reason" value={data.reason} />
      {data.note && <p className="mt-1">Note: {data.note}</p>}
      <div className="border-t border-dashed border-black my-2" />
      <Row label="Original paid" value={gbp(data.originalPence)} />
      <div className="flex justify-between gap-2 my-1 px-1 py-1 border-2 border-black font-black text-sm">
        <span>REFUNDED NOW</span><span className="tabular-nums">{gbp(data.refundedNowPence)}</span>
      </div>
      {data.vat && <Row label={data.vat.label} value={gbp(data.vat.vatPence)} />}
      <Row label="Refunded to date" value={gbp(data.refundedToDatePence)} />
      <Row label="Net balance" value={gbp(data.netPence)} strong />
      <div className="border-t border-dashed border-black my-2" />
      <Row label="Issued by" value={data.issuedBy} />
      <p className="text-center mt-3 font-bold">Manager / Customer Copy</p>
    </div>
  )
}

/**
 * Preview + print for one refund. `title` lets the post-refund prompt ask its question;
 * `autoPrint` prints as soon as the slip has loaded (reprint buttons). `firstPrint` is for a
 * refund just made: on a device with the Epson it prints by itself, unless the kitchen board
 * has already taken the slip.
 */
export function RefundReceiptModal({
  refundId, title = 'Refund receipt', dismissLabel = 'Close', autoPrint = false, firstPrint = false, onClose,
}: {
  refundId: string
  title?: string
  dismissLabel?: string
  autoPrint?: boolean
  firstPrint?: boolean
  onClose: () => void
}) {
  const [data, setData] = useState<RefundReceiptData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const browser = usePrintOnce()
  const epson = useEpsonPrinter()
  const printing = browser.printing || epson.printing
  const { print: browserPrint } = browser
  const { print: epsonPrint } = epson

  /** To the Epson when this device has one set up, otherwise the browser's print window. */
  const print = useCallback(() => {
    if (!data) return
    epsonPrint({ label: `Refund receipt ${data.orderRef}`, slip: (width) => refundSlip(data, { width }), browserPrint })
  }, [data, epsonPrint, browserPrint])

  useEffect(() => {
    let live = true
    fetch(`/api/admin/refunds/receipt?id=${encodeURIComponent(refundId)}`)
      .then(async (r) => {
        const body = await r.json().catch(() => ({}))
        if (!r.ok) throw new Error(body.error ?? `HTTP ${r.status}`)
        if (live) setData(body.receipt)
      })
      .catch((e: Error) => { if (live) setError(e.message) })
    return () => { live = false }
  }, [refundId])

  const autoPrinted = useRef(false)
  useEffect(() => {
    if (!data || !autoPrint || autoPrinted.current) return
    autoPrinted.current = true
    print()
  }, [data, autoPrint, print])

  const [auto, setAuto] = useState<'sent' | 'elsewhere' | 'failed' | null>(null)
  const claimed = useRef(false)
  useEffect(() => {
    if (!firstPrint || claimed.current || getPrinterWidth() === null) return
    claimed.current = true
    // Not tied to this window staying open: a claimed slip has to print.
    claimRefundSlips(refundId).then(([slip]) => {
      if (slip) epsonPrint({ label: `Refund receipt ${slip.orderRef}`, slip: (width) => refundSlip(slip, { width }), browserPrint })
      setAuto(slip ? 'sent' : 'elsewhere')
    }).catch(() => setAuto('failed'))
  }, [firstPrint, refundId, epsonPrint, browserPrint])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <>
      {data && <PrintPortal><RefundReceiptSlip data={data} print /></PrintPortal>}
      <div className="fixed inset-0 z-[300] bg-black/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4" onClick={onClose}>
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="refund-receipt-title"
          onClick={(e) => e.stopPropagation()}
          className="w-full sm:max-w-md max-h-[92vh] flex flex-col bg-[#171515] border border-white/10 rounded-t-2xl sm:rounded-2xl"
        >
          <div className="flex items-start gap-3 px-5 pt-5 pb-3">
            <h2 id="refund-receipt-title" className="flex-1 font-bold text-white text-base leading-snug">{title}</h2>
            <button type="button" onClick={onClose} aria-label="Close" className="w-11 h-11 -mr-2 -mt-2 shrink-0 rounded-xl flex items-center justify-center text-zinc-400 hover:text-white hover:bg-white/5">
              <X className="w-5 h-5" />
            </button>
          </div>
          {auto && (
            <p role="status" className="px-5 pb-3 text-sm text-zinc-300">
              {auto === 'sent' ? 'Sent to the receipt printer.'
                : auto === 'elsewhere' ? 'The kitchen board is printing this receipt.'
                  : 'This receipt did not print by itself. Use the button below.'}
            </p>
          )}
          <div className="flex-1 overflow-auto px-5 pb-3 flex justify-center">
            {error ? (
              <p role="alert" className="text-sm text-red-400 py-8">Could not load the receipt: {error}</p>
            ) : data ? (
              <RefundReceiptSlip data={data} />
            ) : (
              <Loader2 className="w-6 h-6 animate-spin text-zinc-500 my-10" aria-label="Loading receipt" />
            )}
          </div>
          <div className="flex flex-col-reverse sm:flex-row gap-2 p-5 border-t border-white/10">
            <button type="button" onClick={onClose} className="min-h-11 flex-1 rounded-xl border border-white/12 text-zinc-200 font-semibold hover:bg-white/5">
              {dismissLabel}
            </button>
            <button
              type="button"
              onClick={print}
              disabled={!data || printing}
              className="min-h-11 flex-1 rounded-xl bg-[#E4002B] hover:bg-[#c50025] text-white font-bold inline-flex items-center justify-center gap-2 disabled:opacity-50"
            >
              <Printer className="w-4 h-4" /> {printing ? 'Printing…' : 'Print Refund Receipt'}
            </button>
          </div>
        </div>
      </div>
    </>
  )
}
