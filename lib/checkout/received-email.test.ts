import { describe, it, expect, vi, beforeEach } from 'vitest'

// Rows the mocked `orders` update returns: empty means the order was no longer pending.
let updatedRows: Array<{ id: string; user_id: string | null }> = []
let orderRow: Record<string, unknown> | null = null

vi.mock('next/server', () => ({ after: (task: () => unknown) => task() }))
vi.mock('@/lib/email', () => ({ sendOrderStatusEmail: vi.fn() }))
vi.mock('@/lib/supabase-admin', () => {
  const chain = (result: () => unknown) => {
    const c: Record<string, unknown> = {}
    for (const m of ['update', 'select', 'eq']) c[m] = () => c
    c.maybeSingle = async () => result()
    c.then = (resolve: (v: unknown) => unknown) => resolve(result())
    return c
  }
  return {
    supabaseAdmin: {
      from: () => ({
        update: () => chain(() => ({ data: updatedRows, error: null })),
        select: () => chain(() => ({ data: orderRow, error: null })),
      }),
      auth: { admin: { getUserById: async () => ({ data: { user: { email: 'account@b.test' } } }) } },
    },
  }
})

import { markPaidAndNotify, receiptAddressOf, receivedEmailData } from './received-email'
import { sendOrderStatusEmail } from '@/lib/email'

const paidSession = { payment_status: 'paid', payment_intent: 'pi_1', metadata: { orderId: 'order-1' } }

describe('markPaidAndNotify', () => {
  beforeEach(() => {
    vi.mocked(sendOrderStatusEmail).mockClear()
    updatedRows = [{ id: 'order-1', user_id: null }]
    orderRow = {
      id: 'order-1', customer_name: 'Sam', customer_email: 'guest@b.test', total_amount: '12.50',
      delivery_address: null, order_items: [{ item_name: 'Wings', quantity: 2, notes: null, unit_price: 6.25 }],
    }
  })

  it('emails the receipt address once payment moves the order', async () => {
    await markPaidAndNotify(paidSession)
    await vi.waitFor(() => expect(sendOrderStatusEmail).toHaveBeenCalledTimes(1))
    expect(sendOrderStatusEmail).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'order-1', total_amount: 12.5, items: [{ name: 'Wings', quantity: 2 }] }),
      'received',
      'guest@b.test',
    )
  })

  it('sends nothing when the other path already moved the order', async () => {
    updatedRows = []
    await markPaidAndNotify(paidSession)
    expect(sendOrderStatusEmail).not.toHaveBeenCalled()
  })

  it('sends nothing for an unpaid session', async () => {
    await markPaidAndNotify({ ...paidSession, payment_status: 'unpaid' })
    expect(sendOrderStatusEmail).not.toHaveBeenCalled()
  })

  it('falls back to the account email when no receipt address was saved', async () => {
    updatedRows = [{ id: 'order-1', user_id: 'user-1' }]
    orderRow = { ...orderRow, customer_email: null }
    await markPaidAndNotify(paidSession)
    await vi.waitFor(() =>
      expect(sendOrderStatusEmail).toHaveBeenCalledWith(expect.anything(), 'received', 'account@b.test'))
  })
})

describe('received email helpers', () => {
  it('ignores a receipt address that is not an email', () => {
    expect(receiptAddressOf({ customer_email: 'not-an-email' })).toBeNull()
    expect(receiptAddressOf({ customer_email: ' a@b.test ' })).toBe('a@b.test')
  })

  it('labels a free reward line', () => {
    const data = receivedEmailData({
      id: 'o', customer_name: null, customer_email: null, total_amount: 3, delivery_address: null,
      order_items: [{ item_name: 'Free Wings', quantity: 1, notes: 'Free reward item', unit_price: 0 }],
    })
    expect(data.items).toEqual([{ name: 'Free Wings (Free reward item)', quantity: 1 }])
  })
})
