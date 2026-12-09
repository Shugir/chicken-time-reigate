import { describe, it, expect, vi, beforeEach } from 'vitest'

// Rows the mocked `orders` update returns: empty means the order was no longer pending.
let updatedRows: Array<{ id: string; user_id: string | null; status: string }> = []
let orderRow: Record<string, unknown> | null = null

vi.mock('next/server', () => ({ after: (task: () => unknown) => task() }))
vi.mock('@/lib/email', () => ({ sendOrderConfirmedEmail: vi.fn() }))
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

import { markPaid, sendOrderConfirmation, receiptAddressOf, confirmationEmailData } from './confirmation-email'
import { sendOrderConfirmedEmail } from '@/lib/email'

const paidSession = { payment_status: 'paid', payment_intent: 'pi_1', metadata: { orderId: 'order-1' } }

beforeEach(() => {
  vi.mocked(sendOrderConfirmedEmail).mockClear()
  updatedRows = [{ id: 'order-1', user_id: null, status: 'preparing' }]
  orderRow = {
    id: 'order-1', customer_name: 'Sam', customer_email: 'guest@b.test', total_amount: '12.50',
    delivery_address: null, order_items: [{ item_name: 'Wings', quantity: 2, notes: null, unit_price: 6.25 }],
  }
})

describe('sendOrderConfirmation', () => {
  it('emails the receipt address typed at checkout', async () => {
    await sendOrderConfirmation('order-1', null)
    expect(sendOrderConfirmedEmail).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'order-1', total_amount: 12.5, items: [{ name: 'Wings', quantity: 2 }] }),
      'guest@b.test',
    )
  })

  it('falls back to the account email when no receipt address was saved', async () => {
    orderRow = { ...orderRow, customer_email: null }
    await sendOrderConfirmation('order-1', 'user-1')
    expect(sendOrderConfirmedEmail).toHaveBeenCalledWith(expect.anything(), 'account@b.test')
  })
})

describe('markPaid', () => {
  it('sends nothing when payment leaves the order waiting for the kitchen', async () => {
    updatedRows = [{ id: 'order-1', user_id: null, status: 'pending_approval' }]
    await markPaid({ ...paidSession, payment_status: 'unpaid' }, { authorised: true })
    expect(sendOrderConfirmedEmail).not.toHaveBeenCalled()
  })

  it('sends the confirmation once when auto-accept moves the order straight to accepted', async () => {
    await markPaid(paidSession)
    await vi.waitFor(() => expect(sendOrderConfirmedEmail).toHaveBeenCalledTimes(1))
  })

  it('sends nothing when the other path already moved the order', async () => {
    updatedRows = []
    await markPaid(paidSession)
    expect(sendOrderConfirmedEmail).not.toHaveBeenCalled()
  })

  it('sends nothing for an unpaid session', async () => {
    await markPaid({ ...paidSession, payment_status: 'unpaid' })
    expect(sendOrderConfirmedEmail).not.toHaveBeenCalled()
  })
})

describe('confirmation email helpers', () => {
  it('ignores a receipt address that is not an email', () => {
    expect(receiptAddressOf({ customer_email: 'not-an-email' })).toBeNull()
    expect(receiptAddressOf({ customer_email: ' a@b.test ' })).toBe('a@b.test')
  })

  it('labels a free reward line', () => {
    const data = confirmationEmailData({
      id: 'o', customer_name: null, customer_email: null, total_amount: 3, delivery_address: null,
      order_items: [{ item_name: 'Free Wings', quantity: 1, notes: 'Free reward item', unit_price: 0 }],
    })
    expect(data.items).toEqual([{ name: 'Free Wings (Free reward item)', quantity: 1 }])
  })
})
