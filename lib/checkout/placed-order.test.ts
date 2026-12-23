import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { storedCartCount } from '@/lib/cart-events'
import { CART_KEY, CART_SPENT_EVENT, PENDING_KEY, type StorageLike } from '@/lib/use-cart'
import { PLACED_ORDER_KEY, rememberPlacedOrder, settlePlacedOrder, spendCart } from './placed-order'

const g = globalThis as { window?: EventTarget }
let original: EventTarget | undefined
let data: Map<string, string>
let storage: StorageLike
let spent: number

beforeEach(() => {
  original = g.window
  g.window = new EventTarget()
  spent = 0
  g.window.addEventListener(CART_SPENT_EVENT, () => { spent += 1 })
  data = new Map([
    [CART_KEY, JSON.stringify({ a: { qty: 2 } })], [PENDING_KEY, JSON.stringify({ b: { qty: 1 } })],
    ['pendingCart', '[]'], ['pendingDeals', '[]'], ['pendingPins', '[]'], ['fulfillment_mode', 'pickup'],
  ])
  storage = {
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => { data.set(k, v) },
    removeItem: (k) => { data.delete(k) },
  }
})
afterEach(() => { g.window = original })

describe('a paid order empties the cart', () => {
  it('drops the cart, queued lines and checkout copy, and tells the page', () => {
    spendCart(storage)
    expect(storedCartCount(storage)).toBe(0)
    expect([...data.keys()]).toEqual(['fulfillment_mode'])
    expect(spent).toBe(1)
  })

  it('does so on the next visit when the customer never came back from Stripe', async () => {
    rememberPlacedOrder(storage, 'o1')
    for (const status of ['pending_approval', 'preparing', 'delivered']) {
      data.set(PLACED_ORDER_KEY, 'o1').set(CART_KEY, JSON.stringify({ a: { qty: 2 } }))
      await settlePlacedOrder(storage, async () => status)
      expect([status, storedCartCount(storage), data.has(PLACED_ORDER_KEY)]).toEqual([status, 0, false])
    }
  })

  it('keeps the cart while the order is unpaid or its status is unknown, and asks again later', async () => {
    rememberPlacedOrder(storage, 'o1')
    for (const status of ['pending', null]) await settlePlacedOrder(storage, async () => status)
    expect([storedCartCount(storage), data.get(PLACED_ORDER_KEY)]).toEqual([3, 'o1'])
  })

  it('keeps the cart of a cancelled order and stops asking', async () => {
    rememberPlacedOrder(storage, 'o1')
    await settlePlacedOrder(storage, async () => 'cancelled')
    expect([storedCartCount(storage), data.has(PLACED_ORDER_KEY), spent]).toEqual([3, false, 0])
  })

  it('leaves a newer order alone when the answer about an older one arrives late', async () => {
    rememberPlacedOrder(storage, 'o1')
    await settlePlacedOrder(storage, async () => { rememberPlacedOrder(storage, 'o2'); return 'preparing' })
    expect([storedCartCount(storage), data.get(PLACED_ORDER_KEY)]).toEqual([3, 'o2'])
  })

  it('asks nothing when no order was placed', async () => {
    rememberPlacedOrder(storage, undefined)
    await settlePlacedOrder(storage, async () => { throw new Error('asked') })
    expect(storedCartCount(storage)).toBe(3)
  })
})
