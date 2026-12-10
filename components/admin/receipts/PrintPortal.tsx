'use client'

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

/**
 * Renders a print slip as a direct child of <body>. In print, globals.css hides every
 * other body child with display:none, so the page collapses to the slip alone: one sheet,
 * one copy. (A position:fixed slip over a long page is repeated by the browser on every
 * printed sheet, which is how one click used to print two receipts.)
 */
export function PrintPortal({ children }: { children: ReactNode }) {
  const [mounted, setMounted] = useState(false)
  // eslint-disable-next-line react-hooks/set-state-in-effect -- portal target exists only after mount
  useEffect(() => { setMounted(true) }, [])
  if (!mounted) return null
  return createPortal(<div className="receipt-portal">{children}</div>, document.body)
}

/** How long the Print trigger stays disabled when the browser never fires `afterprint`. */
export const PRINT_GUARD_MS = 2000

export interface PrintGuardDeps {
  print: () => void
  onBusy: (busy: boolean) => void
  /** Subscribe to `afterprint`; returns the unsubscribe. */
  onAfterPrint: (cb: () => void) => () => void
  schedule: (cb: () => void, ms: number) => void
  frame: (cb: () => void) => void
}

/**
 * One print() per tap: a second tap while the dialog is opening (or a re-render that
 * asks again) is ignored until `afterprint`, or PRINT_GUARD_MS as a fallback.
 */
export function createPrintGuard(deps: PrintGuardDeps): { request: () => boolean } {
  let busy = false
  return {
    request() {
      if (busy) return false
      busy = true
      deps.onBusy(true)
      let done = false
      let unsubscribe = () => {}
      const release = () => {
        if (done) return
        done = true
        busy = false
        unsubscribe()
        deps.onBusy(false)
      }
      unsubscribe = deps.onAfterPrint(release)
      deps.schedule(release, PRINT_GUARD_MS)
      // Let the portal paint before the dialog snapshots the page.
      deps.frame(deps.print)
      return true
    },
  }
}

export function usePrintOnce(): { printing: boolean; print: () => void } {
  const [printing, setPrinting] = useState(false)
  const guard = useRef<ReturnType<typeof createPrintGuard> | null>(null)
  const print = useCallback(() => {
    guard.current ??= createPrintGuard({
      print: () => window.print(),
      onBusy: setPrinting,
      onAfterPrint: (cb) => {
        window.addEventListener('afterprint', cb)
        return () => window.removeEventListener('afterprint', cb)
      },
      schedule: (cb, ms) => { setTimeout(cb, ms) },
      frame: (cb) => { requestAnimationFrame(cb) },
    })
    guard.current.request()
  }, [])
  return { printing, print }
}
