import { describe, it, expect, vi, beforeEach } from 'vitest'

const retrieve = vi.fn()
const updates: { patch: Record<string, unknown>; id: unknown }[] = []
let updateError: { message: string } | null = null

vi.mock('@/lib/kitchen/stripe-adapter', () => ({ retrievePaymentFee: (id: string) => retrieve(id) }))
vi.mock('@/lib/supabase-admin', () => ({
  supabaseAdmin: {
    from: () => ({
      update: (patch: Record<string, unknown>) => ({
        eq: async (_c: string, id: unknown) => { updates.push({ patch, id }); return { error: updateError } },
      }),
    }),
  },
}))

import { feeFromIntent, recordStripeFee, syncOrderFee, type IntentWithBalanceTx } from './stripe-fees'

const intent = (tx: unknown) => ({ latest_charge: { balance_transaction: tx } }) as IntentWithBalanceTx

beforeEach(() => {
  retrieve.mockReset()
  updates.length = 0
  updateError = null
})

describe('feeFromIntent', () => {
  it('reads the real fee and net from the expanded balance transaction', () => {
    expect(feeFromIntent(intent({ id: 'txn_1', fee: 37, net: 1563 }))).toEqual({ feePence: 37, netPence: 1563, balanceTxId: 'txn_1' })
  })
  it('returns null rather than guessing when the data is missing or unexpanded', () => {
    expect(feeFromIntent(null)).toBeNull()
    expect(feeFromIntent({ latest_charge: null })).toBeNull()
    expect(feeFromIntent({ latest_charge: 'ch_1' })).toBeNull()
    expect(feeFromIntent(intent(null))).toBeNull()
    expect(feeFromIntent(intent('txn_1'))).toBeNull()
    expect(feeFromIntent(intent({ id: 'txn_1', fee: 1.5, net: 10 }))).toBeNull()
  })
})

describe('syncOrderFee / recordStripeFee', () => {
  it('stores fee, net, balance transaction and sync time on the order', async () => {
    retrieve.mockResolvedValue(intent({ id: 'txn_9', fee: 25, net: 975 }))
    expect(await syncOrderFee('o1', 'pi_1')).toBe(true)
    expect(retrieve).toHaveBeenCalledWith('pi_1')
    expect(updates).toHaveLength(1)
    expect(updates[0].id).toBe('o1')
    expect(updates[0].patch).toMatchObject({ stripe_fee_pence: 25, stripe_net_pence: 975, stripe_balance_tx_id: 'txn_9' })
    expect(typeof updates[0].patch.stripe_fee_synced_at).toBe('string')
  })

  it('writes nothing when Stripe has no balance transaction yet', async () => {
    retrieve.mockResolvedValue(intent(null))
    expect(await syncOrderFee('o1', 'pi_1')).toBe(false)
    expect(updates).toHaveLength(0)
  })

  it('surfaces a database error from syncOrderFee', async () => {
    retrieve.mockResolvedValue(intent({ id: 'txn_9', fee: 25, net: 975 }))
    updateError = { message: 'boom' }
    await expect(syncOrderFee('o1', 'pi_1')).rejects.toThrow('boom')
  })

  it('recordStripeFee never throws, so a Stripe hiccup cannot block an accept', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    retrieve.mockRejectedValue(new Error('Stripe down'))
    await expect(recordStripeFee('o1', 'pi_1')).resolves.toBeUndefined()
    expect(spy).toHaveBeenCalled()
    spy.mockRestore()
  })

  it('recordStripeFee skips orders with no payment intent', async () => {
    await recordStripeFee('o1', null)
    expect(retrieve).not.toHaveBeenCalled()
  })
})
