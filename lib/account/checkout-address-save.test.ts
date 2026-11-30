import { describe, it, expect, vi, beforeEach } from 'vitest'
import { saveCheckoutContactAndAddress } from './checkout-address-save'

/**
 * Checkout's write side. The save must be total: it runs after the Stripe session exists,
 * so any failure here has to be swallowed rather than returned to the payment path. This
 * exercises the real function against a stubbed admin client, including the failures the
 * old version silently ignored (an update whose error was never checked).
 */

type Call = { table: string; op: string; payload?: unknown; filters: Record<string, unknown> }

const calls: Call[] = []
let profileExists = true
let updateError: { message: string } | null = null
let insertError: { message: string } | null = null

function builder(table: string) {
  const call: Call = { table, op: 'select', filters: {} }
  calls.push(call)
  const chain: Record<string, unknown> = {
    select: () => chain,
    eq: (column: string, value: unknown) => { call.filters[column] = value; return chain },
    limit: () => chain,
    order: () => chain,
    update: (payload: unknown) => { call.op = 'update'; call.payload = payload; return chain },
    insert: (payload: unknown) => { call.op = 'insert'; call.payload = payload; return chain },
    maybeSingle: async () => {
      if (call.op === 'select' && table === 'profiles') {
        return { data: profileExists ? { id: call.filters.id } : null, error: null }
      }
      if (call.op === 'select' && table === 'customer_addresses') {
        return { data: null, error: null }
      }
      return { data: null, error: null }
    },
    then: (resolve: (value: unknown) => unknown) => {
      if (call.op === 'update') return Promise.resolve(resolve({ data: null, error: updateError }))
      if (call.op === 'insert' && table === 'customer_addresses') {
        return Promise.resolve(resolve({ data: null, error: insertError }))
      }
      if (call.op === 'insert') return Promise.resolve(resolve({ data: null, error: insertError }))
      // A select returning a list (the "any addresses yet?" check).
      return Promise.resolve(resolve({ data: [], error: null }))
    },
  }
  return chain
}

vi.mock('@/lib/supabase-admin', () => ({
  supabaseAdmin: { from: (table: string) => builder(table) },
}))

const order = {
  order_id: 'order-1',
  order_type: 'delivery',
  customer_name: 'Jane Smith',
  customer_phone: '07700 900000',
  delivery_address: '12 Bell Street, Reigate, Surrey, RH2 9AE',
  delivery_postcode: 'RH2 9AE',
}

beforeEach(() => {
  calls.length = 0
  profileExists = true
  updateError = null
  insertError = null
})

describe('saveCheckoutContactAndAddress', () => {
  it('writes name and phone to the profile and files the address', async () => {
    const result = await saveCheckoutContactAndAddress('user-1', order)

    const profileUpdate = calls.find((c) => c.table === 'profiles' && c.op === 'update')
    expect(profileUpdate?.payload).toEqual({ full_name: 'Jane Smith', phone: '07700 900000' })

    const addressInsert = calls.find((c) => c.table === 'customer_addresses' && c.op === 'insert')
    expect(addressInsert?.payload).toMatchObject({
      user_id: 'user-1',
      recipient_name: 'Jane Smith',
      phone: '07700 900000',
      address_line1: '12 Bell Street',
      postcode: 'RH2 9AE',
      is_default: true,
    })
    expect(result.saved).toBe(true)
  })

  it('creates the profile row when the sign-up trigger has not made one', async () => {
    profileExists = false
    await saveCheckoutContactAndAddress('user-1', order)
    const profileInsert = calls.find((c) => c.table === 'profiles' && c.op === 'insert')
    expect(profileInsert?.payload).toEqual({ id: 'user-1', full_name: 'Jane Smith', phone: '07700 900000' })
  })

  it('never throws when a write fails: checkout has already taken the money', async () => {
    updateError = { message: 'permission denied for table profiles' }
    await expect(saveCheckoutContactAndAddress('user-1', order)).resolves.toBeDefined()
  })

  it('still files the address when only the profile write failed', async () => {
    updateError = { message: 'permission denied' }
    await saveCheckoutContactAndAddress('user-1', order)
    expect(calls.some((c) => c.table === 'customer_addresses' && c.op === 'insert')).toBe(true)
  })

  it('saves contact only for a collection order', async () => {
    await saveCheckoutContactAndAddress('user-1', { ...order, order_type: 'pickup', delivery_address: null })
    expect(calls.some((c) => c.table === 'customer_addresses' && c.op === 'insert')).toBe(false)
    expect(calls.some((c) => c.table === 'profiles' && c.op === 'update')).toBe(true)
  })
})
