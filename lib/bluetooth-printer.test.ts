import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { connectPrinter, printSlip, type SerialLike, type SerialPortLike } from './bluetooth-printer'

const OK = 0x12 // DLE EOT reply, nothing wrong
const COVER_OPEN = 0x16
const PAPER_OUT = 0x72 // DLE EOT 4: roll sensor sees no paper
const PRINTED = 0x00 // GS r 1 reply

interface Behaviour {
  /** Replies to DLE EOT 2, DLE EOT 4 and GS r 1. Null, or undefined for `done`, stays silent. */
  offline?: number | null
  roll?: number
  done?: number
  /** How many open() calls fail first. */
  openFails?: number
  /** Bytes the printer volunteers as soon as the port opens. */
  noise?: number[]
}

function fakePort(b: Behaviour = {}) {
  const { offline = OK, roll = OK, openFails = 0, noise } = b
  const done = 'done' in b ? b.done : PRINTED
  let fails = openFails
  const log = { sent: [] as number[], opens: 0, closes: 0, isOpen: false, overlapped: false }
  const port: { -readonly [K in keyof SerialPortLike]: SerialPortLike[K] } = {
    readable: null,
    writable: null,
    async open() {
      log.opens++
      if (log.isOpen) { log.overlapped = true; throw new DOMException('open', 'InvalidStateError') }
      if (fails > 0) { fails--; throw new DOMException('no', 'NetworkError') }
      log.isOpen = true
      let out!: ReadableStreamDefaultController<Uint8Array>
      port.readable = new ReadableStream<Uint8Array>({ start(c) { out = c } })
      if (noise) out.enqueue(new Uint8Array(noise))
      const reply = (n: number | null | undefined) => { if (n != null) out.enqueue(new Uint8Array([n])) }
      port.writable = new WritableStream<Uint8Array>({
        write(chunk) {
          log.sent.push(...chunk)
          const s = String.fromCharCode(...chunk)
          if (s.includes('\x10\x04\x02')) reply(offline)
          if (s.includes('\x10\x04\x04')) reply(roll)
          if (s.includes('\x1dr\x01')) reply(done)
        },
      })
    },
    async close() { log.closes++; log.isOpen = false },
  }
  return { port, log, text: () => String.fromCharCode(...log.sent) }
}

const serialOf = (...ports: SerialPortLike[]): SerialLike => ({
  getPorts: async () => ports,
  requestPort: async () => ports[0],
})

/** Runs a print to its end with every wait fast-forwarded. */
async function outcome(p: Promise<void>): Promise<string> {
  const settled = p.then(() => 'printed', (e: { code: string }) => e.code)
  await vi.runAllTimersAsync()
  return settled
}

beforeEach(() => { vi.useFakeTimers() })
afterEach(() => { vi.useRealTimers() })

describe('printSlip', () => {
  it('sends the slip, waits for the printer to say it printed, then lets go of it', async () => {
    const { port, log, text } = fakePort()
    expect(await outcome(printSlip('HELLO', serialOf(port)))).toBe('printed')
    expect(text()).toContain('HELLO')
    expect(text().indexOf('\x1dr\x01')).toBeGreaterThan(text().indexOf('HELLO'))
    expect(log.closes).toBe(1)
  })

  it('tries again when another app is holding the printer', async () => {
    const { port, log } = fakePort({ openFails: 2 })
    expect(await outcome(printSlip('HELLO', serialOf(port)))).toBe('printed')
    expect(log.opens).toBe(3)
  })

  it('reports an unreachable printer once it has given up', async () => {
    const { port, text } = fakePort({ openFails: 99 })
    expect(await outcome(printSlip('HELLO', serialOf(port)))).toBe('unreachable')
    expect(text()).toBe('')
  })

  it.each([
    ['cover_open', { offline: COVER_OPEN }],
    ['no_paper', { roll: PAPER_OUT }],
  ] as const)('sends nothing to print when the printer says %s', async (code, behaviour) => {
    const { port, log, text } = fakePort(behaviour)
    expect(await outcome(printSlip('HELLO', serialOf(port)))).toBe(code)
    expect(text()).not.toContain('HELLO')
    expect(log.closes).toBe(1)
  })

  it('does not claim success when the printer never confirms', async () => {
    const { port, log } = fakePort({ done: undefined })
    expect(await outcome(printSlip('HELLO', serialOf(port)))).toBe('unconfirmed')
    expect(log.closes).toBe(1)
  })

  it('prints anyway when the printer does not answer the status check', async () => {
    const { port, text } = fakePort({ offline: null })
    expect(await outcome(printSlip('HELLO', serialOf(port)))).toBe('printed')
    expect(text()).toContain('HELLO')
  })

  it('ignores status another app asked the printer to send', async () => {
    // An automatic status block: 0xx1xx00 then three bytes without bit 4.
    const { port, text } = fakePort({ noise: [0x14, 0x00, 0x0f, 0x0f], roll: PAPER_OUT })
    expect(await outcome(printSlip('HELLO', serialOf(port)))).toBe('no_paper')
    expect(text()).not.toContain('HELLO')
  })

  it('prints two slips one after the other, never both at once', async () => {
    const { port, log, text } = fakePort()
    const serial = serialOf(port)
    const both = Promise.all([printSlip('FIRST', serial), printSlip('SECOND', serial)]).then(() => {})
    expect(await outcome(both)).toBe('printed')
    expect(log.overlapped).toBe(false)
    expect(text().indexOf('SECOND')).toBeGreaterThan(text().indexOf('FIRST'))
  })

  it('still prints the next slip after one has failed', async () => {
    const bad = fakePort({ roll: PAPER_OUT })
    const good = fakePort()
    const first = outcome(printSlip('A', serialOf(bad.port)))
    const second = outcome(printSlip('B', serialOf(good.port)))
    expect(await first).toBe('no_paper')
    expect(await second).toBe('printed')
  })

  it('says when no printer has been chosen, or the browser cannot do it', async () => {
    expect(await outcome(printSlip('A', serialOf()))).toBe('not_connected')
    expect(await outcome(printSlip('A', null))).toBe('unsupported')
  })
})

describe('connectPrinter', () => {
  // Seen on the shop tablet: a printer had been picked, but Chrome listed none.
  it('prints on the chosen printer even when the browser lists none afterwards', async () => {
    const { port, text } = fakePort()
    const serial: SerialLike = { getPorts: async () => [], requestPort: async () => port }
    await connectPrinter(serial)
    expect(await outcome(printSlip('HELLO', serial))).toBe('printed')
    expect(text()).toContain('HELLO')
  })

  it('prints on the printer chosen last, not one allowed earlier', async () => {
    const old = fakePort()
    const chosen = fakePort()
    const serial: SerialLike = { getPorts: async () => [old.port, chosen.port], requestPort: async () => chosen.port }
    await connectPrinter(serial)
    expect(await outcome(printSlip('HELLO', serial))).toBe('printed')
    expect(old.text()).toBe('')
  })

  it('reports a closed picker as cancelled', async () => {
    const serial: SerialLike = {
      getPorts: async () => [],
      requestPort: async () => { throw new DOMException('none', 'NotFoundError') },
    }
    await expect(connectPrinter(serial)).rejects.toMatchObject({ code: 'cancelled' })
  })
})
