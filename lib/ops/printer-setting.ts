import type { SlipWidth } from '@/lib/escpos'

// Whether this device prints on the Epson, and its paper width. Kept on the device: the
// shop tablet has the printer paired, an office computer does not.
const KEY = 'ct-epson-width'
const listeners = new Set<() => void>()
/** Used when storage is blocked, so the setting still works until the page closes. */
let memory: SlipWidth | null = null

/** Characters per line on this device's Epson, or null when none is set up. */
export function getPrinterWidth(): SlipWidth | null {
  try {
    const saved = Number(localStorage.getItem(KEY))
    return saved === 48 || saved === 35 ? saved : null
  } catch {
    return memory
  }
}

export function setPrinterWidth(width: SlipWidth | null) {
  memory = width
  try {
    if (width === null) localStorage.removeItem(KEY)
    else localStorage.setItem(KEY, String(width))
  } catch { /* storage blocked: `memory` holds it */ }
  listeners.forEach((l) => l())
}

export function subscribePrinter(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
