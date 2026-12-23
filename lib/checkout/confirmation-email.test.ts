import { describe, it, expect, vi, beforeEach } from 'vitest'

// Rows the mocked `orders` update returns: empty means the order was no longer pending.
let updatedRows: Array<{ id: string; user_id: string | null; status: string }> = []
let orderRow: Record<string, unknown> | null = null
// What the other tables answer; a table not listed has no rows.
let tables: Record<string, { data: unknown; error: unknown }> = {}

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
      from: (table: string) => ({
        update: () => chain(() => ({ data: updatedRows, error: null })),
        select: () => chain(() => table === 'orders' ? { data: orderRow, error: null } : tables[table] ?? { data: null, error: null }),
      }),
      auth: { admin: { getUserById: async () => ({ data: { user: { email: 'account@b.test' } } }) } },
    },
  }
})

import { markPaid, sendOrderConfirmation, receiptAddressOf } from './confirmation-email'
import { sendOrderConfirmedEmail } from '@/lib/email'

const paidSession = { payment_status: 'paid', payment_intent: 'pi_1', metadata: { orderId: 'order-1' } }

beforeEach(() => {
  vi.mocked(sendOrderConfirmedEmail).mockClear()
  updatedRows = [{ id: 'order-1', user_id: null, status: 'preparing' }]
  tables = {}
  orderRow = {
    id: 'order-1', customer_name: 'Sam', customer_email: 'guest@b.test', total_amount: '12.50',
    delivery_address: null, order_type: 'pickup', order_items: [{ id: 'i1', item_name: 'Wings', quantity: 2, notes: null, unit_price: 6.25 }],
  }
})

describe('sendOrderConfirmation', () => {
  it('emails the receipt address typed at checkout', async () => {
    await sendOrderConfirmation('order-1', null)
    expect(sendOrderConfirmedEmail).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'order-1', total_amount: 12.5, receipt: expect.objectContaining({ totalPence: 1250, lines: [expect.objectContaining({ name: 'Wings', quantity: 2, pence: 1250 })] }) }),
      'guest@b.test',
    )
  })

  it('falls back to the account email when no receipt address was saved', async () => {
    orderRow = { ...orderRow, customer_email: null }
    await sendOrderConfirmation('order-1', 'user-1')
    expect(sendOrderConfirmedEmail).toHaveBeenCalledWith(expect.anything(), 'account@b.test')
  })

  const discounts = () => vi.mocked(sendOrderConfirmedEmail).mock.calls[0][0].receipt.discounts

  it('itemises the vouchers this order used, and not one it gave back', async () => {
    orderRow = { ...orderRow, total_amount: 7.5, discount_applied: 5, promo_code_used: '0000-0000-0018' }
    const voucher = { code: '000000000018', voucher_campaigns: { customer_title: '£5 OFF', offer_type: 'fixed_amount' } }
    tables.voucher_redemptions = { error: null, data: [
      { state: 'redeemed', discount_pence: 500, vouchers: voucher },
      { state: 'released', discount_pence: 300, vouchers: { ...voucher, code: '000000000026' } },
    ] }
    await sendOrderConfirmation('order-1', null)
    expect(discounts()).toEqual([{ label: 'Voucher: £5 OFF (0000-0000-0018)', pence: 500 }])
  })

  it('names the loyalty reward the way the rewards page does', async () => {
    orderRow = { ...orderRow, total_amount: 11.5, points_redeemed: 100 }
    tables.unlocked_rewards = { error: null, data: { promotions: { code: 'REWARD_SAVING', discount_type: 'flat', discount_value: 1 } } }
    await sendOrderConfirmation('order-1', 'user-1')
    expect(discounts()).toEqual([{ label: 'Loyalty reward: Reward Saving', pence: 100 }])
  })

  it('looks the promo code up to split off a flash deal', async () => {
    orderRow = { ...orderRow, total_amount: 9.5, discount_applied: 3, promo_code_used: 'TWO' }
    tables.promotions = { error: null, data: { promo_type: 'VOUCHER', discount_type: 'flat', discount_value: 2 } }
    await sendOrderConfirmation('order-1', null)
    expect(discounts()).toEqual([{ label: 'Promo code: TWO', pence: 200 }, { label: 'Flash deal', pence: 100 }])
  })

  it('still sends, and still adds up, when the discount details cannot be read', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    orderRow = { ...orderRow, total_amount: 7.5, discount_applied: 5, promo_code_used: '0000-0000-0018' }
    const broken = { data: null, error: { message: 'down' } }
    tables = { voucher_redemptions: broken, unlocked_rewards: broken, promotions: broken }
    await sendOrderConfirmation('order-1', null)
    expect(discounts()).toEqual([{ label: 'Voucher: 0000-0000-0018', pence: 500 }])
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
})
