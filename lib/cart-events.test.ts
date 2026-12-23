import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { requestOpenCart, storedCartCount, OPEN_CART_EVENT } from './cart-events'
import { CART_KEY, PENDING_KEY, type StorageLike } from './use-cart'

function memoryStorage(seed: Record<string, string> = {}): StorageLike {
  const data = new Map(Object.entries(seed))
  return {
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => { data.set(k, v) },
    removeItem: (k) => { data.delete(k) },
  }
}

describe('storedCartCount', () => {
  it('is 0 for an empty or unreadable cart', () => {
    expect(storedCartCount(memoryStorage())).toBe(0)
    expect(storedCartCount(memoryStorage({ [CART_KEY]: '{not json' }))).toBe(0)
  })

  it('counts the quantity of each line, a deal as one, plus queued lines, without consuming the queue', () => {
    const storage = memoryStorage({
      [CART_KEY]: JSON.stringify({
        a: { qty: 2 },
        d: { qty: 2, deal: { id: 'x', name: 'Box', price: 9, units: Array(17).fill({}) } },
        z: { qty: 0 },
      }),
      [PENDING_KEY]: JSON.stringify({ b: { qty: 1 } }),
    })
    expect(storedCartCount(storage)).toBe(5)
    expect(storage.getItem(PENDING_KEY)).not.toBeNull()
  })

  it('ignores lines whose saved quantity is not a whole number above zero', () => {
    const cart = { a: { qty: 2 }, b: { qty: '34' }, c: { qty: null }, d: null, e: { qty: -3 }, f: { qty: 1.5 }, g: {} }
    expect(storedCartCount(memoryStorage({ [CART_KEY]: JSON.stringify(cart) }))).toBe(2)
  })
})

describe('requestOpenCart', () => {
  const g = globalThis as { window?: EventTarget }
  let original: EventTarget | undefined
  beforeEach(() => { original = g.window; g.window = new EventTarget() })
  afterEach(() => { g.window = original })

  it('reports false when no page drawer is listening', () => {
    expect(requestOpenCart()).toBe(false)
  })

  it('reports true when a page drawer takes the event', () => {
    g.window!.addEventListener(OPEN_CART_EVENT, (e) => e.preventDefault())
    expect(requestOpenCart()).toBe(true)
  })
})
