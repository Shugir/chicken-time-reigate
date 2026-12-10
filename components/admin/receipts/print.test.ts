import { describe, it, expect, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createPrintGuard, PRINT_GUARD_MS } from './PrintPortal'
import { parseReceiptKind } from './utils'

function harness() {
  const print = vi.fn()
  const busy: boolean[] = []
  let afterPrint: (() => void) | null = null
  let timer: (() => void) | null = null
  const guard = createPrintGuard({
    print, onBusy: (b) => busy.push(b),
    onAfterPrint: (cb) => { afterPrint = cb; return () => { afterPrint = null } },
    schedule: (cb, ms) => { expect(ms).toBe(PRINT_GUARD_MS); timer = cb },
    frame: (cb) => cb(),
  })
  return { guard, print, busy, fireAfterPrint: () => afterPrint?.(), fireTimer: () => timer?.() }
}

describe('createPrintGuard: one dialog per tap', () => {
  it('a double tap prints once', () => {
    const h = harness()
    expect(h.guard.request()).toBe(true)
    expect(h.guard.request()).toBe(false)
    expect(h.print).toHaveBeenCalledTimes(1)
    expect(h.busy).toEqual([true])
  })
  it('afterprint re-enables the trigger; the fallback timer does too, once', () => {
    const h = harness()
    h.guard.request()
    h.fireAfterPrint()
    h.fireTimer() // late fallback must not flip state again
    expect(h.busy).toEqual([true, false])
    expect(h.guard.request()).toBe(true)
    expect(h.print).toHaveBeenCalledTimes(2)
  })
  it('without afterprint, the timer releases it', () => {
    const h = harness()
    h.guard.request()
    h.fireTimer()
    expect(h.guard.request()).toBe(true)
  })
})

describe('print CSS: a portalled slip prints alone, on one sheet', () => {
  const css = readFileSync(join(process.cwd(), 'app', 'globals.css'), 'utf8')
  const print = css.slice(css.indexOf('@media print'))
  it('hides every other body child from layout and keeps the slip in flow', () => {
    expect(print).toMatch(/body:has\(> \.receipt-portal\) > \*:not\(\.receipt-portal\)\s*\{\s*display: none !important;/)
    expect(print).toMatch(/\.receipt-portal \.receipt-print\s*\{\s*position: static !important;/)
  })
})

describe('receipt drawer prints through the portal', () => {
  const src = readFileSync(join(process.cwd(), 'components', 'admin', 'receipts', 'ReceiptDrawer.tsx'), 'utf8')
  it('renders exactly one CustomerReceipt, inside PrintPortal, and never calls window.print itself', () => {
    expect(src.match(/<CustomerReceipt /g)).toHaveLength(1)
    expect(src).toContain('<PrintPortal><CustomerReceipt order={order} /></PrintPortal>')
    expect(src).not.toContain('window.print')
  })
})

describe('parseReceiptKind', () => {
  it('reads the tab, defaulting to All', () => {
    expect(parseReceiptKind('refunds')).toBe('refunds')
    expect(parseReceiptKind('orders')).toBe('orders')
    expect(parseReceiptKind(null)).toBe('all')
    expect(parseReceiptKind('junk')).toBe('all')
  })
})
