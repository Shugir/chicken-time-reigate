// Prints straight to the shop's Epson TM-m30II from Chrome on Android, over Bluetooth.
//
// A web page's window.print() only reaches printers the tablet's own print service knows,
// which a Bluetooth receipt printer is not. Chrome 138+ on Android can open the printer's
// Bluetooth serial port directly (Web Serial), so slips go there with no print dialog.
//
// The connection is opened for one slip and closed again: other apps on the tablet, such
// as Uber Eats, print to the same printer and need it free.

import { slipBytes } from './escpos'

/** The parts of the Web Serial API used here; TypeScript's DOM types do not include it. */
export interface SerialPortLike {
  readonly readable: ReadableStream<Uint8Array> | null
  readonly writable: WritableStream<Uint8Array> | null
  open(options: { baudRate: number }): Promise<void>
  close(): Promise<void>
}
export interface SerialLike {
  getPorts(): Promise<SerialPortLike[]>
  requestPort(): Promise<SerialPortLike>
}

const MESSAGES = {
  unsupported: 'This browser cannot print over Bluetooth. Update Chrome, then try again.',
  cancelled: 'No printer was chosen.',
  not_connected: 'The printer is not connected to this app. Tap Connect printer.',
  unreachable: 'Could not reach the printer. Check it is switched on, near the tablet and not printing from another app.',
  cover_open: 'The printer cover is open. Close it, then try again.',
  no_paper: 'The printer is out of paper. Put in a new roll, then try again.',
  printer_error: 'The printer reports an error. Switch it off and on, then try again.',
  unconfirmed: 'The printer did not confirm this one. Check whether it came out before printing it again.',
} as const

export type PrinterErrorCode = keyof typeof MESSAGES

export class PrinterError extends Error {
  constructor(readonly code: PrinterErrorCode) {
    super(MESSAGES[code])
    this.name = 'PrinterError'
  }
}

export function browserSerial(): SerialLike | null {
  if (typeof navigator === 'undefined') return null
  return (navigator as Navigator & { serial?: SerialLike }).serial ?? null
}

const OPEN_TRIES = 4
const OPEN_RETRY_MS = 1500
const OPEN_TIMEOUT_MS = 10_000
const STATUS_TIMEOUT_MS = 4000
const WRITE_TIMEOUT_MS = 10_000
/** Long enough for the printer to work through a long order. */
const PRINT_TIMEOUT_MS = 25_000
const CLOSE_TIMEOUT_MS = 2000

const sleep = (ms: number) => new Promise<void>((resolve) => { setTimeout(resolve, ms) })

/** Rejects with `code` when `work` fails or takes longer than `ms`. */
function within<T>(work: Promise<T>, ms: number, code: PrinterErrorCode): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new PrinterError(code)), ms)
    work.then(
      (value) => { clearTimeout(timer); resolve(value) },
      () => { clearTimeout(timer); reject(new PrinterError(code)) },
    )
  })
}

/** Closing must never hang or hide the result of the print. */
const quietly = (work: Promise<unknown> | undefined) =>
  Promise.race([Promise.resolve(work).catch(() => {}), sleep(CLOSE_TIMEOUT_MS)])

async function openPort(port: SerialPortLike) {
  for (let attempt = 1; ; attempt++) {
    const opening = port.open({ baudRate: 115200 })
    try {
      return await within(opening, OPEN_TIMEOUT_MS, 'unreachable')
    } catch (err) {
      // An open that finishes after we stopped waiting would keep the printer from everyone.
      opening.then(() => port.close()).catch(() => {})
      if (attempt === OPEN_TRIES) throw err
      await sleep(OPEN_RETRY_MS)
    }
  }
}

// Every status byte has a fixed pattern, so a reply is never mistaken for another kind:
// real-time status (DLE EOT) is 0xx1xx10, paper status (GS r) is 0xx0xxxx.
const isRealtime = (b: number) => (b & 0b10010011) === 0b00010010
const isPaperStatus = (b: number) => (b & 0b10010000) === 0

const OFFLINE_CAUSE = '\x10\x04\x02'
const ROLL_SENSOR = '\x10\x04\x04'
/** Reset, and switch off status messages another app may have asked the printer to send. */
const QUIET = '\x1b@\x1da\x00'
/** Answered only once everything before it has been printed. */
const PRINTED = '\x1dr\x01'

async function printOn(port: SerialPortLike, slip: string) {
  await openPort(port)
  const writer = port.writable!.getWriter()
  const reader = port.readable!.getReader()

  let onByte: (b: number) => void = () => {}
  const pump = (async () => {
    for (;;) {
      const { value, done } = await reader.read()
      if (done) return
      for (const b of value) onByte(b)
    }
  })().catch(() => {}) // the port dropped: whoever is waiting times out

  /** Sends bytes and waits for the matching status byte. */
  const ask = async (bytes: string, match: (b: number) => boolean, ms: number, code: PrinterErrorCode) => {
    const reply = new Promise<number>((resolve) => { onByte = (b) => { if (match(b)) resolve(b) } })
    await within(writer.write(slipBytes(bytes)), WRITE_TIMEOUT_MS, code)
    return within(reply, ms, code)
  }
  const checkReady = async () => {
    let offline: number
    try {
      offline = await ask(OFFLINE_CAUSE, isRealtime, STATUS_TIMEOUT_MS, 'unreachable')
    } catch {
      return // The port did open, so no answer is not a reason to refuse: print, and let the confirmation decide.
    }
    if (offline & 0x04) throw new PrinterError('cover_open')
    if (offline & 0x20) throw new PrinterError('no_paper')
    if (offline & 0x40) throw new PrinterError('printer_error')
    const roll = await ask(ROLL_SENSOR, isRealtime, STATUS_TIMEOUT_MS, 'unreachable')
    if (roll & 0x60) throw new PrinterError('no_paper')
  }

  try {
    await within(writer.write(slipBytes(QUIET)), WRITE_TIMEOUT_MS, 'unreachable')
    // Asked first, so a slip is never left waiting in a printer that cannot print it.
    await checkReady()
    // Epson warns that closing the connection early loses data still in the Bluetooth
    // buffer, so hold it open until the printer has caught up.
    await ask(slip + PRINTED, isPaperStatus, PRINT_TIMEOUT_MS, 'unconfirmed')
  } finally {
    await quietly(reader.cancel())
    await quietly(pump)
    try { reader.releaseLock() } catch { /* still busy: the port is closing anyway */ }
    try { writer.releaseLock() } catch { /* as above */ }
    await quietly(port.close())
  }
}

/** One slip at a time: the printer takes one connection. */
let queue: Promise<unknown> = Promise.resolve()

/**
 * The printer picked since the page opened. Used before getPorts(), which came back empty on
 * the shop tablet after a printer had been picked.
 */
const picked = new WeakMap<SerialLike, SerialPortLike>()

export const hasPickedPrinter = (serial = browserSerial()) => serial !== null && picked.has(serial)

/** Prints a slip on the connected printer. Rejects with a PrinterError. */
export function printSlip(slip: string, serial: SerialLike | null = browserSerial()): Promise<void> {
  const job = queue.then(async () => {
    if (!serial) throw new PrinterError('unsupported')
    const port = picked.get(serial) ?? (await serial.getPorts())[0]
    if (!port) throw new PrinterError('not_connected')
    await printOn(port, slip)
  })
  queue = job.catch(() => {})
  return job
}

/** Shows Chrome's list of paired printers. Must run straight from a tap. */
export async function connectPrinter(serial: SerialLike | null = browserSerial()): Promise<void> {
  if (!serial) throw new PrinterError('unsupported')
  try {
    picked.set(serial, await serial.requestPort())
  } catch {
    throw new PrinterError('cancelled')
  }
}
