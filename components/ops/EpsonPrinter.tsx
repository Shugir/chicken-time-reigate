'use client'

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { usePathname } from 'next/navigation'
import { AlertTriangle, Printer, X } from 'lucide-react'
import { connectPrinter, hasPickedPrinter, printSlip, PrinterError } from '@/lib/bluetooth-printer'
import { testSlip, type SlipWidth } from '@/lib/escpos'
import { getPrinterWidth, setPrinterWidth, subscribePrinter } from '@/lib/ops/printer-setting'

export interface PrintJob {
  /** What staff see if it fails, e.g. "Receipt #A1B2C3". */
  label: string
  slip: (width: SlipWidth) => string | Promise<string>
  /** The browser's own print window: used when no Epson is set up, or by choice after a failure. */
  browserPrint: () => void
}

interface Failure {
  id: number
  job: PrintJob
  error: PrinterError
  /** The screen that asked for the print. Once it closes, the browser has nothing to print from. */
  board: object
}

// Shared by every screen: staff close a receipt, or switch board, and a print that fails
// afterwards must still be reported.
let failures: Failure[] = []
let nextId = 0
const NONE: Failure[] = []
const listeners = new Set<() => void>()
const openBoards = new Set<object>()

function setFailures(next: Failure[]) {
  failures = next
  listeners.forEach((l) => l())
}
function subscribeFailures(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
const dismiss = (id: number) => setFailures(failures.filter((f) => f.id !== id))

const asPrinterError = (err: unknown) => (err instanceof PrinterError ? err : new PrinterError('printer_error'))

export function useEpsonPrinter() {
  const width = useSyncExternalStore(subscribePrinter, getPrinterWidth, () => null)
  const [printing, setPrinting] = useState(0)
  const shown = useSyncExternalStore(subscribeFailures, () => failures, () => NONE)
  const [board] = useState(() => ({}))
  useEffect(() => {
    openBoards.add(board)
    return () => {
      openBoards.delete(board)
      if (failures.some((f) => f.board === board)) setFailures([...failures])
    }
  }, [board])

  const send = useCallback(async (job: PrintJob, paper: SlipWidth, from: object = board) => {
    setPrinting((n) => n + 1)
    try {
      await printSlip(await job.slip(paper))
    } catch (err) {
      setFailures([...failures, { id: nextId++, job, error: asPrinterError(err), board: from }])
    } finally {
      setPrinting((n) => n - 1)
    }
  }, [board])

  /** Prints on the Epson set up on this device, or in the browser when there is none. */
  const print = useCallback((job: PrintJob) => {
    const paper = getPrinterWidth()
    if (paper === null) job.browserPrint()
    else void send(job, paper)
  }, [send])

  const retry = useCallback(async (failure: Failure) => {
    // Several slips can be waiting: once the printer is picked for one, the rest just print.
    if (failure.error.code === 'not_connected' && !hasPickedPrinter()) {
      try {
        await connectPrinter()
      } catch {
        return // the picker was closed: the message stays up
      }
    }
    dismiss(failure.id)
    const paper = getPrinterWidth()
    if (paper === null && openBoards.has(failure.board)) failure.job.browserPrint()
    else void send(failure.job, paper ?? 48, failure.board)
  }, [send])

  return { width, printing: printing > 0, failures: shown, print, retry }
}

type EpsonPrinter = ReturnType<typeof useEpsonPrinter>

/** One row per slip that did not print, until staff retry or dismiss it. */
export function PrintFailures({ printer }: { printer: EpsonPrinter }) {
  if (printer.failures.length === 0) return null
  const button = 'min-h-[44px] rounded-lg px-3 text-sm font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white'
  return (
    <div role="alert" className="max-h-[40vh] shrink-0 overflow-y-auto border-b border-red-500/40 bg-[#2a1214] print:hidden">
      {printer.failures.map((failure) => (
        <div key={failure.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2.5 sm:px-6">
          <AlertTriangle size={18} className="shrink-0 text-red-300" aria-hidden="true" />
          <p className="min-w-0 flex-1 basis-60 text-sm text-red-100">
            <span className="font-black">{failure.job.label} did not print. </span>{failure.error.message}
          </p>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => void printer.retry(failure)} className={`${button} bg-brand-red text-white hover:bg-brand-red/90`}>
              {failure.error.code === 'not_connected' ? 'Connect printer' : failure.error.code === 'unconfirmed' ? 'Print again' : 'Try again'}
            </button>
            {openBoards.has(failure.board) && (
              <button type="button" onClick={() => { dismiss(failure.id); failure.job.browserPrint() }} className={`${button} bg-white/10 text-white hover:bg-white/20`}>
                Use tablet printing
              </button>
            )}
            <button type="button" aria-label={`Dismiss ${failure.job.label}`} onClick={() => dismiss(failure.id)} className={`${button} bg-white/10 text-white hover:bg-white/20`}>
              <X size={16} aria-hidden="true" />
            </button>
          </div>
        </div>
      ))}
    </div>
  )
}

/** The admin's one place for prints that failed, last in the layout. The dispatch board shows its own. */
export function AdminPrintFailures() {
  const printer = useEpsonPrinter()
  if (usePathname() === '/admin/dispatch') return null
  // Above the refund receipt window (z-300), and at the bottom to keep its close button clear.
  // Sticky, not fixed: it takes up room, so the end of a long page can scroll clear of it.
  return <div className="sticky bottom-0 z-[310]"><PrintFailures printer={printer} /></div>
}

/** The set-up button for admin pages. */
export function AdminPrinterSetup() {
  return <PrinterSetupButton printer={useEpsonPrinter()} />
}

const PAPER: { width: SlipWidth; label: string }[] = [
  { width: 48, label: '80mm (wide)' },
  { width: 35, label: '58mm (narrow)' },
]

/** Header button and the set-up window behind it. The set-up is kept on this device. */
export function PrinterSetupButton({ printer }: { printer: EpsonPrinter }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [paper, setPaper] = useState<SlipWidth>(48)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null)
  const { width } = printer

  function open() {
    setPaper(width ?? 48)
    setNote(null)
    dialog.current?.showModal()
  }

  function choosePaper(next: SlipWidth) {
    setPaper(next)
    if (width !== null) setPrinterWidth(next)
  }

  async function run(connectFirst: boolean) {
    setBusy(true)
    setNote(null)
    try {
      if (connectFirst) {
        await connectPrinter()
        // Kept even if the test slip fails, or the next Reprint would quietly open the
        // browser's print window instead of saying what is wrong with the Epson.
        setPrinterWidth(paper)
      }
      await printSlip(testSlip(paper))
      setNote({ ok: true, text: 'Test slip printed. Receipts on this device now go to the Epson.' })
    } catch (err) {
      setNote({ ok: false, text: asPrinterError(err).message })
    } finally {
      setBusy(false)
    }
  }

  const button = 'min-h-[44px] w-full rounded-xl px-3 text-sm font-bold transition-colors disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white'
  return (
    <>
      <button
        type="button"
        onClick={open}
        title={width === null ? 'Set up the Epson receipt printer on this device' : 'Epson receipt printer settings'}
        className={`h-11 shrink-0 inline-flex items-center gap-2 rounded-lg px-3 text-xs font-bold whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white ${
          width === null ? 'bg-white/10 text-white/70 hover:bg-white/20' : 'bg-emerald-500/20 text-emerald-300 hover:bg-emerald-500/30'
        }`}
      >
        <Printer size={14} aria-hidden="true" />
        <span aria-live="polite">{printer.printing ? 'Printing…' : width === null ? 'Set Up Printer' : 'Epson On'}</span>
      </button>

      <dialog
        ref={dialog}
        aria-labelledby="printer-title"
        className="m-auto w-[calc(100%-2rem)] max-w-sm rounded-2xl border border-white/15 bg-[#1a1a1a] p-6 text-white shadow-2xl backdrop:bg-black/70 print:hidden"
      >
        <h2 id="printer-title" className="text-base font-black">Receipt printer</h2>
        <p className="mt-1 text-sm text-white/70">
          Pair the Epson in the tablet&apos;s Bluetooth settings first. Then connect it here and pick it from the list.
        </p>

        <fieldset className="mt-4">
          <legend className="text-xs font-bold text-white/70">Paper width</legend>
          <div className="mt-1.5 grid grid-cols-2 gap-2">
            {PAPER.map((p) => (
              <label key={p.width} className="flex min-h-[44px] cursor-pointer items-center gap-2 rounded-xl border border-white/15 px-3 text-sm font-bold has-checked:border-brand-red has-checked:bg-brand-red/15 has-focus-visible:ring-2 has-focus-visible:ring-white">
                <input type="radio" name="paper" className="accent-brand-red" checked={paper === p.width} onChange={() => choosePaper(p.width)} />
                {p.label}
              </label>
            ))}
          </div>
        </fieldset>

        {note && (
          <p role={note.ok ? 'status' : 'alert'} className={`mt-4 rounded-lg px-3 py-2 text-sm ${note.ok ? 'bg-emerald-500/15 text-emerald-200' : 'bg-red-500/15 text-red-200'}`}>
            {note.text}
          </p>
        )}

        <div className="mt-4 space-y-2">
          <button type="button" disabled={busy} onClick={() => void run(true)} className={`${button} bg-brand-red text-white hover:bg-brand-red/90`}>
            {busy ? 'Working…' : width === null ? 'Connect printer and print a test' : 'Choose the printer again'}
          </button>
          {width !== null && (
            <>
              <button type="button" disabled={busy} onClick={() => void run(false)} className={`${button} bg-white/10 hover:bg-white/20`}>Print a test slip</button>
              <button type="button" disabled={busy} onClick={() => { setPrinterWidth(null); setNote(null) }} className={`${button} bg-white/10 hover:bg-white/20`}>Stop using the Epson on this device</button>
            </>
          )}
          <button type="button" onClick={() => dialog.current?.close()} className={`${button} border border-white/15 text-white/80 hover:text-white`}>Close</button>
        </div>
      </dialog>
    </>
  )
}
