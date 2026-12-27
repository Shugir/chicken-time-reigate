import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import type { PriceBooster } from '@/lib/pricing/price-booster'
import { rewardPointsCost, type LoyaltyRates } from '@/lib/loyalty/rates'

const USER_ID = 'user-1'

interface RewardRow {
  id:               string
  discount_type:    string
  discount_value:   number
  min_order_amount: number
  points_cost:      number
  reward_config:    Record<string, unknown>
}

// --- mutable fixture state, reset per test ---
let balance = 0
let rewards: Record<string, RewardRow> = {}
let promoCodes: Record<string, { discount_type: string; discount_value: number; min_order_amount: number }> = {}
let redeemedRewardIds: Set<string>
let rewardFailureCode: string | null = null
let orderRows: Set<string>
let insertedOrder: Record<string, unknown> | null = null
let insertedOrderItems: Record<string, unknown>[]
let menuItems: Record<string, { id: string; name: string; is_available: boolean }> = {}
let freeItemInsertFails = false
let menuItemRows: Record<string, unknown>[]
let zoneRows: Record<string, unknown>[]
let dealRows: Record<string, unknown>[]
let orderUpdates: Record<string, unknown>[]
let loyaltyTxns: Record<string, unknown>[]
let stripeSessionCreated = false
let stripeDown = false
let sessionParams: Record<string, unknown> = {}
let currentTierId: string | null = null
let tiers: Record<string, { multiplier: number }> = {}
let rates: LoyaltyRates | null = null
let maintenanceMode = false
/** The answer from the database, or a failed check. */
let suspended: boolean | 'broken' = false
let suspensionChecks: Record<string, unknown>[] = []
let orderMode: Record<string, unknown> | null = {}
let authEmail: string | null = 'a@b.test'
let staffEmails: Set<string> = new Set()

let orderSeq = 0

vi.mock('stripe', () => ({
  default: class {
    coupons = { create: async () => ({ id: 'coupon_1' }) }
    checkout = {
      sessions: {
        create: async (params: Record<string, unknown>) => {
          if (stripeDown) throw new Error('Stripe is down')
          sessionParams = params
          stripeSessionCreated = true
          return { id: 'cs_1', url: 'https://stripe.test/cs_1' }
        },
      },
    }
  },
}))

const returnReward = vi.fn(async () => true)
vi.mock('@/lib/loyalty/award', () => ({ returnReward: (...a: unknown[]) => returnReward(...(a as [])) }))

vi.mock('@/lib/email', () => ({ sendOrderConfirmedEmail: vi.fn() }))

let activeBooster: PriceBooster | null = null
vi.mock('@/lib/pricing/price-booster-server', () => ({ loadActiveBooster: async () => activeBooster }))

vi.mock('@supabase/ssr', () => ({
  createServerClient: vi.fn(() => ({
    auth: { getUser: async () => ({ data: { user: authEmail ? { id: USER_ID, email: authEmail } : null } }) },
  })),
}))

vi.mock('@/lib/supabase-admin', () => ({
  supabaseAdmin: {
    from(table: string) {
      const filters: Record<string, unknown> = {}
      let op: 'select' | 'insert' | 'update' | 'delete' = 'select'
      let payload: unknown

      const rows = (): unknown[] => {
        if (table === 'deals') return dealRows
        if (table === 'menu_items') return menuItemRows
        if (table === 'delivery_zones') return zoneRows
        return []
      }

      const one = () => {
        if (table === 'store_settings') {
          if (!orderMode) return { data: null, error: { message: 'down' } }
          return { data: { is_accepting_orders: true, business_hours: null, holidays: null, maintenance_mode: maintenanceMode, ...orderMode }, error: null }
        }
        if (table === 'staff_permissions') {
          return { data: staffEmails.has(String(filters.email)) ? { role: 'owner' } : null, error: null }
        }
        if (table === 'profiles') {
          return { data: { loyalty_points: balance, current_tier_id: currentTierId }, error: null }
        }
        if (table === 'loyalty_rates') return rates ? { data: rates, error: null } : { data: null, error: { message: 'down' } }
        if (table === 'loyalty_tiers') return { data: tiers[String(filters.id)] ?? null, error: null }
        if (table === 'menu_items') return { data: menuItems[String(filters.id)] ?? null, error: null }
        if (table === 'promotions') {
          if (filters.promo_type === 'REWARD') {
            return { data: rewards[String(filters.id)] ?? null, error: null }
          }
          return { data: promoCodes[String(filters.code)] ?? null, error: null }
        }
        if (table === 'orders' && op === 'insert') {
          const id = `order-${++orderSeq}`
          orderRows.add(id)
          insertedOrder = payload as Record<string, unknown>
          return { data: { id }, error: null }
        }
        return { data: null, error: null }
      }

      const builder = {
        select: () => builder,
        eq: (column: string, value: unknown) => { filters[column] = value; return builder },
        in: () => builder,
        order: () => builder,
        limit: () => builder,
        insert: (row: unknown) => { op = 'insert'; payload = row; return builder },
        update: (row: unknown) => { op = 'update'; payload = row; return builder },
        delete: () => { op = 'delete'; return builder },
        single: async () => one(),
        maybeSingle: async () => one(),
        then: (resolve: (r: { data: unknown; error: unknown }) => unknown) => {
          if (op === 'delete' && table === 'orders') orderRows.delete(String(filters.id))
          if (op === 'update' && table === 'orders') orderUpdates.push(payload as Record<string, unknown>)
          if (op === 'insert' && table === 'loyalty_transactions') loyaltyTxns.push(payload as Record<string, unknown>)
          if (op === 'insert' && table === 'order_items') {
            const inserted = (Array.isArray(payload) ? payload : [payload]) as Record<string, unknown>[]
            if (freeItemInsertFails && inserted.some((r) => r.notes === 'Free reward item')) {
              return Promise.resolve(resolve({ data: null, error: { message: 'insert failed' } }))
            }
            insertedOrderItems.push(...inserted)
          }
          return Promise.resolve(resolve({ data: op === 'select' ? rows() : null, error: null }))
        },
      }
      return builder
    },

    // Lazy like the real PostgrestBuilder: the side effect only runs once the
    // chain is consumed, so an un-awaited .rpc() leaves state untouched and
    // fails the test rather than passing on an eager mock.
    rpc(fn: string, args: Record<string, unknown>) {
      const run = () => {
        if (fn === 'adjust_loyalty') {
          balance = Math.max(0, balance + (args.delta as number))
          return { data: null, error: null }
        }
        if (fn === 'ordering_suspended') {
          suspensionChecks.push(args)
          return suspended === 'broken' ? { data: null, error: { message: 'down' } } : { data: suspended, error: null }
        }
        if (fn !== 'redeem_reward') throw new Error(`unexpected rpc: ${fn}`)
        if (rewardFailureCode) {
          return { data: null, error: { code: rewardFailureCode, message: 'rejected' } }
        }
        const promoId = String(args.p_promotion_id)
        const reward = rewards[promoId]
        if (!reward) return { data: null, error: { code: 'LY001', message: 'Reward not found' } }
        if (redeemedRewardIds.has(promoId)) {
          return { data: null, error: { code: 'LY007', message: 'Reward already redeemed' } }
        }
        // The SQL makes the same sum; supabase/tests/loyalty_rates.sql checks it there.
        const cost = rewardPointsCost(reward, rates!)!
        if (balance < cost) {
          return { data: null, error: { code: 'LY006', message: 'Not enough points' } }
        }
        balance -= cost
        redeemedRewardIds.add(promoId)
        return {
          data: {
            promotion_id:     reward.id,
            code:             'REWARD',
            discount_type:    reward.discount_type,
            discount_value:   reward.discount_value,
            min_order_amount: reward.min_order_amount,
            reward_config:    reward.reward_config,
            points_spent:     cost,
            new_balance:      balance,
          },
          error: null,
        }
      }
      return {
        then: (resolve: (r: { data: unknown; error: unknown }) => unknown) =>
          Promise.resolve(resolve(run())),
      }
    },
  },
}))

import { POST } from './route'
import { sendOrderConfirmedEmail } from '@/lib/email'

const CART = [{
  menu_item_id: 'item-1',
  name: 'Wings', price: 10, quantity: 2, totalPrice: 20, extras: [], removals: [],
}]

const checkoutRequest = (body: Record<string, unknown>) =>
  new NextRequest('http://localhost/api/checkout', {
    method: 'POST',
    body: JSON.stringify({ items: CART, delivery_fee: 3, postcode: 'SW1A 1AA', order_type: 'delivery', ...body }),
  })

const makeReward = (over: Partial<RewardRow> = {}): RewardRow => ({
  id: 'reward-1',
  discount_type: 'free_delivery',
  discount_value: 0,
  min_order_amount: 0,
  points_cost: 500,
  reward_config: {},
  ...over,
})

function resetFixtures() {
  stripeDown = false
  returnReward.mockClear()
  balance = 1000
  rewards = { 'reward-1': makeReward() }
  rates = { points_per_pound_earned: 10, points_per_pound_spent: 5 }
  promoCodes = { SAVE5: { discount_type: 'flat', discount_value: 5, min_order_amount: 0 } }
  redeemedRewardIds = new Set()
  rewardFailureCode = null
  orderRows = new Set()
  insertedOrder = null
  insertedOrderItems = []
  menuItems = { 'menu-9': { id: 'menu-9', name: 'Free Wings', is_available: true } }
  freeItemInsertFails = false
  menuItemRows = [{
    id: 'item-1', name: 'Wings', is_available: true, sold_out_extras: null, price: 10, category: 'chicken',
    drinks_regular: [{ name: 'Coke', price: 1.5 }],
    spicy_levels: [{ name: 'Mild', price: 0 }, { name: 'Hot', price: 0 }],
  }]
  zoneRows = [{ postcode_prefix: 'SW', delivery_fee: 3, free_delivery_threshold: null }]
  dealRows = []
  orderUpdates = []
  loyaltyTxns = []
  stripeSessionCreated = false
  currentTierId = null
  tiers = { std: { multiplier: 1 }, gold: { multiplier: 1.5 } }
  maintenanceMode = false
  suspended = false
  suspensionChecks = []
  orderMode = {}
  authEmail = 'a@b.test'
  staffEmails = new Set(['admin@b.test'])
  activeBooster = null
}

describe('POST /api/checkout — order received email', () => {
  beforeEach(() => { resetFixtures(); vi.mocked(sendOrderConfirmedEmail).mockClear() })

  // The email waits for payment: it is sent from the webhook / confirm path.
  it('sends no email before the customer has paid', async () => {
    const res = await POST(checkoutRequest({ customer_email: 'guest@b.test' }))

    expect(res.status).toBe(200)
    expect(sendOrderConfirmedEmail).not.toHaveBeenCalled()
  })
})

describe('POST /api/checkout — reward redemption', () => {
  beforeEach(resetFixtures)

  it('zeroes the delivery fee for a free_delivery reward', async () => {
    const res = await POST(checkoutRequest({ reward_promotion_id: 'reward-1' }))

    expect(res.status).toBe(200)
    expect(insertedOrder!.total_amount).toBe(20)  // subtotal 20, delivery 3 waived
    expect(balance).toBe(500)  // 1000 - 500 reward cost; earned points wait for payment
    expect(stripeSessionCreated).toBe(true)
  })

  it('gives the reward back when the payment page cannot be created', async () => {
    stripeDown = true
    expect((await POST(checkoutRequest({ reward_promotion_id: 'reward-1' }))).status).toBe(500)
    expect(returnReward.mock.calls).toEqual([[`order-${orderSeq}`]])
  })

  it('closes the payment page within the hour, so an unused reward soon comes back', async () => {
    await POST(checkoutRequest({ reward_promotion_id: 'reward-1' }))
    const minutes = (sessionParams.expires_at as number) / 60 - Date.now() / 60_000
    // Stripe refuses anything under 30 minutes.
    expect(minutes).toBeGreaterThan(30)
    expect(minutes).toBeLessThan(60)
    expect(returnReward).not.toHaveBeenCalled()
    await POST(checkoutRequest({}))
    expect(sessionParams).not.toHaveProperty('expires_at')
  })

  it('applies a percentage reward against the subtotal', async () => {
    rewards['reward-1'] = makeReward({ discount_type: 'percentage', discount_value: 25 })

    const res = await POST(checkoutRequest({ reward_promotion_id: 'reward-1' }))

    expect(res.status).toBe(200)
    expect(insertedOrder!.total_amount).toBe(18)  // 20 - 5 + 3 delivery
  })

  it('applies a flat reward capped at the subtotal', async () => {
    rewards['reward-1'] = makeReward({ discount_type: 'flat', discount_value: 100 })

    const res = await POST(checkoutRequest({ reward_promotion_id: 'reward-1' }))

    expect(res.status).toBe(200)
    expect(insertedOrder!.total_amount).toBe(3)  // discount capped at 20, delivery still charged
  })

  it('accepts a free_item reward without discounting the total', async () => {
    rewards['reward-1'] = makeReward({
      discount_type: 'free_item',
      reward_config: { menu_item_id: 'menu-9' },
    })

    const res = await POST(checkoutRequest({ reward_promotion_id: 'reward-1' }))

    expect(res.status).toBe(200)
    expect(insertedOrder!.total_amount).toBe(23)
    expect(redeemedRewardIds.has('reward-1')).toBe(true)
    expect(insertedOrderItems).toContainEqual(
      expect.objectContaining({
        menu_item_id: 'menu-9',
        item_name:    'Free Wings',
        quantity:     1,
        unit_price:   0,
        notes:        'Free reward item',
      }),
    )
  })

  // Deleting the order is only a safe cleanup while nothing has been charged:
  // unlocked_rewards.order_id and loyalty_transactions.order_id are ON DELETE SET
  // NULL, so a delete after redeem_reward leaves the points spent and the reward
  // consumed with no order to show for it.
  it('spends no points when the free item line fails to insert', async () => {
    rewards['reward-1'] = makeReward({
      discount_type: 'free_item',
      reward_config: { menu_item_id: 'menu-9' },
    })
    freeItemInsertFails = true

    const res = await POST(checkoutRequest({ reward_promotion_id: 'reward-1' }))

    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ error: 'Failed to add the free reward item' })
    expect(balance).toBe(1000)
    expect(redeemedRewardIds.size).toBe(0)
    expect(orderRows.size).toBe(0)
    expect(stripeSessionCreated).toBe(false)
  })

  it('rejects a free_item reward whose menu item is unavailable', async () => {
    menuItems['menu-9'].is_available = false
    rewards['reward-1'] = makeReward({
      discount_type: 'free_item',
      reward_config: { menu_item_id: 'menu-9' },
    })

    const res = await POST(checkoutRequest({ reward_promotion_id: 'reward-1' }))

    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({
      error: 'The free item for this reward is currently unavailable',
    })
    expect(balance).toBe(1000)
    expect(orderRows.size).toBe(0)
    expect(stripeSessionCreated).toBe(false)
  })

  it('rejects a free_item reward whose menu item no longer exists', async () => {
    rewards['reward-1'] = makeReward({
      discount_type: 'free_item',
      reward_config: { menu_item_id: 'deleted-item' },
    })

    const res = await POST(checkoutRequest({ reward_promotion_id: 'reward-1' }))

    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({
      error: 'The free item for this reward is currently unavailable',
    })
    expect(balance).toBe(1000)
    expect(orderRows.size).toBe(0)
  })

  it('rejects a free_item reward with no menu item configured', async () => {
    rewards['reward-1'] = makeReward({ discount_type: 'free_item', reward_config: {} })

    const res = await POST(checkoutRequest({ reward_promotion_id: 'reward-1' }))

    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'Reward is misconfigured — please contact us' })
    expect(balance).toBe(1000)
    expect(orderRows.size).toBe(0)
  })

  it('rejects a reward combined with a promo code', async () => {
    const res = await POST(checkoutRequest({ reward_promotion_id: 'reward-1', promo_code: 'SAVE5' }))

    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({
      error: 'A reward and a promo code cannot be used on the same order',
    })
    expect(balance).toBe(1000)
    expect(orderRows.size).toBe(0)
  })

  it('records the reward point spend on the order row', async () => {
    const res = await POST(checkoutRequest({ reward_promotion_id: 'reward-1' }))

    expect(res.status).toBe(200)
    expect(orderUpdates).toContainEqual({ points_earned: 200, points_redeemed: 500 })
  })

  it('rejects a reward when the cart is below its minimum order amount', async () => {
    rewards['reward-1'] = makeReward({ min_order_amount: 25 })

    const res = await POST(checkoutRequest({ reward_promotion_id: 'reward-1' }))

    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'This reward needs a minimum order of £25.00' })
    expect(balance).toBe(1000)
    expect(orderRows.size).toBe(0)
  })

  it('rejects an unknown reward before creating an order', async () => {
    const res = await POST(checkoutRequest({ reward_promotion_id: 'nope' }))

    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'Reward not found' })
    expect(orderRows.size).toBe(0)
  })

  it.each([
    ['LY002', 'Reward is no longer available'],
    ['LY003', 'Reward is not available yet'],
    ['LY004', 'Reward has expired'],
    ['LY005', 'Your tier does not unlock this reward'],
    ['LY006', 'Not enough points for this reward'],
    ['LY007', 'Reward already redeemed'],
    ['LY008', 'Reward is misconfigured — please contact us'],
  ])('maps %s to its own message and deletes the order', async (code, message) => {
    rewardFailureCode = code

    const res = await POST(checkoutRequest({ reward_promotion_id: 'reward-1' }))

    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: message })
    expect(orderRows.size).toBe(0)
    expect(balance).toBe(1000)
    expect(stripeSessionCreated).toBe(false)
  })

  it('surfaces an unrecognised RPC fault as a 500 and still deletes the order', async () => {
    rewardFailureCode = '23505'

    const res = await POST(checkoutRequest({ reward_promotion_id: 'reward-1' }))

    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ error: 'Failed to redeem reward' })
    expect(orderRows.size).toBe(0)
  })

  it('leaves the order in place when the reward succeeds', async () => {
    const res = await POST(checkoutRequest({ reward_promotion_id: 'reward-1' }))

    expect(res.status).toBe(200)
    expect(orderRows.size).toBe(1)
  })
})

describe('POST /api/checkout — orders without a reward', () => {
  beforeEach(resetFixtures)

  it('still applies a promo code and charges the full delivery fee', async () => {
    const res = await POST(checkoutRequest({ promo_code: 'SAVE5' }))

    expect(res.status).toBe(200)
    expect(insertedOrder!.total_amount).toBe(18)  // 20 - 5 + 3
    expect(insertedOrder!.discount_applied).toBe(5)
  })

  it('records zero points redeemed on the order row', async () => {
    const res = await POST(checkoutRequest({}))

    expect(res.status).toBe(200)
    expect(orderUpdates).toContainEqual({ points_earned: 200, points_redeemed: 0 })
  })

  it('records the points but credits nothing until the order is paid', async () => {
    const res = await POST(checkoutRequest({}))

    expect(res.status).toBe(200)
    expect(balance).toBe(1000)
    expect(loyaltyTxns).toEqual([])
  })
})

describe('POST /api/checkout — customizer selections', () => {
  beforeEach(resetFixtures)

  it('persists spicy level, additions and extras with qty and category', async () => {
    const extras = [{ name: 'Coke', price: 1.5, qty: 2, category: 'drinks_regular' }]
    const items = [{
      menu_item_id: 'item-1', name: 'Wings', price: 13, quantity: 1, totalPrice: 13,
      spicy_level: 'Hot', additions: ['Extra Sauce'], extras, removals: [],
    }]

    const res = await POST(new NextRequest('http://localhost/api/checkout', {
      method: 'POST',
      body: JSON.stringify({ items, delivery_fee: 3, postcode: 'SW1A 1AA', order_type: 'delivery' }),
    }))

    expect(res.status).toBe(200)
    expect(insertedOrderItems).toContainEqual(
      expect.objectContaining({ spicy_level: 'Hot', additions: ['Extra Sauce'], extras }),
    )
  })

  it('accepts and prices an extra ingredient from menu_items.extra_ingredients', async () => {
    menuItemRows[0].extra_ingredients = [{ name: 'Extra Cheese', price: 0.75 }]
    const extras = [{ name: 'Extra Cheese', price: 0.75, category: 'extra_ingredients' }]
    const items = [{
      menu_item_id: 'item-1', name: 'Wings', price: 10.75, quantity: 1, totalPrice: 10.75,
      extras, removals: [],
    }]

    const res = await POST(new NextRequest('http://localhost/api/checkout', {
      method: 'POST',
      body: JSON.stringify({ items, delivery_fee: 3, postcode: 'SW1A 1AA', order_type: 'delivery' }),
    }))

    expect(res.status).toBe(200)
    expect(insertedOrderItems).toContainEqual(expect.objectContaining({ extras }))
  })

  it('charges a priced spicy level and stores the level as its plain name', async () => {
    menuItemRows[0].spicy_levels = [{ name: 'Reaper Inferno', price: 0.5 }]
    const items = [{
      menu_item_id: 'item-1', name: 'Wings', price: 10.5, quantity: 2, totalPrice: 21,
      spicy_level: 'Reaper Inferno', extras: [], removals: [],
    }]

    const res = await POST(new NextRequest('http://localhost/api/checkout', {
      method: 'POST',
      body: JSON.stringify({ items, delivery_fee: 3, postcode: 'SW1A 1AA', order_type: 'delivery' }),
    }))

    expect(res.status).toBe(200)
    expect(insertedOrderItems).toContainEqual(
      expect.objectContaining({ unit_price: 10.5, quantity: 2, spicy_level: 'Reaper Inferno' }),
    )
    expect(insertedOrder!.total_amount).toBe(24)  // 21 + 3 delivery
  })

  it('defaults spicy level to null and additions to empty when absent', async () => {
    const res = await POST(checkoutRequest({}))

    expect(res.status).toBe(200)
    expect(insertedOrderItems).toContainEqual(
      expect.objectContaining({ item_name: 'Wings', spicy_level: null, additions: [] }),
    )
  })
})

describe('POST /api/checkout — tier earn multiplier', () => {
  beforeEach(resetFixtures)

  const cartRequest = (items: unknown[]) =>
    new NextRequest('http://localhost/api/checkout', {
      method: 'POST',
      body: JSON.stringify({ items, delivery_fee: 3, postcode: 'SW1A 1AA', order_type: 'delivery' }),
    })

  it('earns the base rate on a Standard 1.00x tier', async () => {
    currentTierId = 'std'

    const res = await POST(checkoutRequest({}))

    expect(res.status).toBe(200)
    expect(orderUpdates).toContainEqual({ points_earned: 200, points_redeemed: 0 })
  })

  it('multiplies the earn on a higher tier', async () => {
    currentTierId = 'gold'

    const res = await POST(checkoutRequest({}))

    expect(res.status).toBe(200)
    expect(orderUpdates).toContainEqual({ points_earned: 300, points_redeemed: 0 })
  })

  it('floors a fractional multiplied earn', async () => {
    currentTierId = 'gold'
    menuItemRows = [{ id: 'item-1', name: 'Wings', is_available: true, sold_out_extras: null, price: 9.99, category: 'chicken' }]
    const items = [{ menu_item_id: 'item-1', name: 'Wings', price: 9.99, quantity: 1, totalPrice: 9.99, extras: [], removals: [] }]

    const res = await POST(cartRequest(items))

    expect(res.status).toBe(200)
    expect(orderUpdates).toContainEqual({ points_earned: 149, points_redeemed: 0 })
  })

  it('falls back to the base rate when the profile has no tier', async () => {
    currentTierId = null

    const res = await POST(checkoutRequest({}))

    expect(res.status).toBe(200)
    expect(orderUpdates).toContainEqual({ points_earned: 200, points_redeemed: 0 })
  })

  it('falls back to the base rate when the tier row is missing', async () => {
    currentTierId = 'deleted-tier'

    const res = await POST(checkoutRequest({}))

    expect(res.status).toBe(200)
    expect(orderUpdates).toContainEqual({ points_earned: 200, points_redeemed: 0 })
  })
})

// The redeem_reward RPC decides eligibility and charges in one indivisible step,
// the way the SQL function does under its row lock. Two requests reaching it
// concurrently must therefore not both succeed — these tests fail if the route
// ever goes back to deciding in JS between two round trips.
describe('POST /api/checkout — concurrent reward redemption', () => {
  beforeEach(resetFixtures)

  it('spends a single balance on only one of two concurrent rewards', async () => {
    balance = 500
    rewards = {
      'reward-1': makeReward({ id: 'reward-1' }),
      'reward-2': makeReward({ id: 'reward-2' }),
    }

    const [first, second] = await Promise.all([
      POST(checkoutRequest({ reward_promotion_id: 'reward-1' })),
      POST(checkoutRequest({ reward_promotion_id: 'reward-2' })),
    ])

    expect([first.status, second.status].sort()).toEqual([200, 400])
    const errors = (await Promise.all([first.json(), second.json()])).map((b) => b.error)
    expect(errors).toContain('Not enough points for this reward')
    expect(redeemedRewardIds.size).toBe(1)
    expect(balance).toBe(0)
    expect(orderRows.size).toBe(1)  // the rejected request's order row is deleted
  })

  it('consumes the same reward once across two concurrent checkouts', async () => {
    balance = 5000

    const [first, second] = await Promise.all([
      POST(checkoutRequest({ reward_promotion_id: 'reward-1' })),
      POST(checkoutRequest({ reward_promotion_id: 'reward-1' })),
    ])

    expect([first.status, second.status].sort()).toEqual([200, 400])
    const errors = (await Promise.all([first.json(), second.json()])).map((b) => b.error)
    expect(errors).toContain('Reward already redeemed')
    expect(balance).toBe(4500)  // 5000 - 500
    expect(orderRows.size).toBe(1)
  })
})

describe('POST /api/checkout — reward vs bundle deal exclusivity', () => {
  const DEAL_CART = [{
    menu_item_id: 'wing',
    name: 'Wings', price: 5, quantity: 2, totalPrice: 10, extras: [], removals: [],
  }]

  const dealCartRequest = (body: Record<string, unknown>) =>
    new NextRequest('http://localhost/api/checkout', {
      method: 'POST',
      body: JSON.stringify({ items: DEAL_CART, delivery_fee: 3, postcode: 'SW1A 1AA', order_type: 'delivery', ...body }),
    })

  beforeEach(() => {
    resetFixtures()
    menuItemRows = [{
      id: 'wing', name: 'Wings', is_available: true, sold_out_extras: null, price: 5, category: 'chicken',
    }]
    dealRows = [{
      id: 'deal-1', type: 'bogo', name: 'BOGO Wings', is_active: true,
      available_from: null, available_until: null,
      config: { buy: { item_ids: ['wing'], qty: 1 }, get: { item_ids: ['wing'], qty: 1, discount: 'free' } },
    }]
  })

  it('applies the bundle deal when no reward is selected', async () => {
    const res = await POST(dealCartRequest({}))

    expect(res.status).toBe(200)
    expect(insertedOrder!.applied_deals).toEqual([
      expect.objectContaining({ deal_id: 'deal-1', savings: 5 }),
    ])
    expect(insertedOrder!.total_amount).toBe(8)  // 10 - 5 deal + 3 delivery
  })

  it('rejects a reward on a cart that already earns a bundle deal', async () => {
    const res = await POST(dealCartRequest({ reward_promotion_id: 'reward-1' }))

    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({
      error: 'A bundle deal already applies to this cart — remove the reward or change your items',
    })
    expect(balance).toBe(1000)
    expect(redeemedRewardIds.size).toBe(0)
    expect(orderRows.size).toBe(0)
  })
})

describe('POST /api/checkout — server-side pricing', () => {
  beforeEach(resetFixtures)

  it('charges the database price, not the totals the client sent', async () => {
    const res = await POST(checkoutRequest({
      items: [{ ...CART[0], totalPrice: 20 }],
    }))

    expect(res.status).toBe(200)
    expect(insertedOrder!.total_amount).toBe(23)  // 2 x 10 + 3 delivery
    expect(insertedOrderItems).toContainEqual(expect.objectContaining({ unit_price: 10, quantity: 2 }))
  })

  it('rejects a tampered unit price', async () => {
    const res = await POST(checkoutRequest({
      items: [{ ...CART[0], price: 0.01, totalPrice: 0.02 }],
    }))

    expect(res.status).toBe(400)
    expect((await res.json()).error).toMatch(/Prices have changed/)
    expect(orderRows.size).toBe(0)
    expect(stripeSessionCreated).toBe(false)
  })

  it('rejects an extra the item does not offer', async () => {
    const res = await POST(checkoutRequest({
      items: [{ ...CART[0], price: 10, extras: [{ name: 'Truffle', price: 0, category: 'add_ons' }] }],
    }))

    expect(res.status).toBe(400)
    expect((await res.json()).error).toMatch(/Truffle is not available/)
    expect(orderRows.size).toBe(0)
  })

  it('prices a quantity extra from the database', async () => {
    const res = await POST(checkoutRequest({
      items: [{
        ...CART[0], quantity: 1, price: 13, totalPrice: 13,
        extras: [{ name: 'Coke', price: 1.5, qty: 2, category: 'drinks_regular' }],
      }],
    }))

    expect(res.status).toBe(200)
    expect(insertedOrder!.total_amount).toBe(16)  // 13 + 3 delivery
  })

  it('ignores a client delivery fee of zero', async () => {
    const res = await POST(checkoutRequest({ delivery_fee: 0 }))

    expect(res.status).toBe(200)
    expect(insertedOrder!.total_amount).toBe(23)
  })

  it('charges no delivery for pickup', async () => {
    const res = await POST(checkoutRequest({ order_type: 'pickup', postcode: undefined, delivery_fee: 3 }))

    expect(res.status).toBe(200)
    expect(insertedOrder!.total_amount).toBe(20)
  })

  it('waives delivery at the zone threshold', async () => {
    zoneRows = [{ postcode_prefix: 'SW', delivery_fee: 3, free_delivery_threshold: 20 }]

    const res = await POST(checkoutRequest({}))

    expect(res.status).toBe(200)
    expect(insertedOrder!.total_amount).toBe(20)
  })

  it('rejects a delivery below the zone minimum order', async () => {
    zoneRows = [{ postcode_prefix: 'SW', delivery_fee: 3, min_order_amount: 25, free_delivery_threshold: null }]

    const res = await POST(checkoutRequest({}))

    expect(res.status).toBe(400)
    expect((await res.json()).error).toBe('Minimum order £25.00 for your area (you have £20.00).')
    expect(orderRows.size).toBe(0)
    expect(stripeSessionCreated).toBe(false)
  })

  it('does not apply the zone minimum to pickup', async () => {
    zoneRows = [{ postcode_prefix: 'SW', delivery_fee: 3, min_order_amount: 25, free_delivery_threshold: null }]

    const res = await POST(checkoutRequest({ order_type: 'pickup', postcode: undefined }))

    expect(res.status).toBe(200)
  })

  it('rejects a delivery outside every zone', async () => {
    const res = await POST(checkoutRequest({ postcode: 'ZZ9 9ZZ' }))

    expect(res.status).toBe(400)
    expect((await res.json()).error).toMatch(/do not deliver/)
    expect(orderRows.size).toBe(0)
  })

  it('rejects a spicy level the item does not offer', async () => {
    const res = await POST(checkoutRequest({ items: [{ ...CART[0], spicy_level: 'Nuclear' }] }))

    expect(res.status).toBe(400)
    expect((await res.json()).error).toBe('Sorry, Nuclear is not available on Wings. Please update your order.')
    expect(orderRows.size).toBe(0)
    expect(stripeSessionCreated).toBe(false)
  })

  it('rejects an empty cart and a line with no menu item', async () => {
    expect((await POST(checkoutRequest({ items: [] }))).status).toBe(400)
    expect((await POST(checkoutRequest({ items: [{ ...CART[0], menu_item_id: undefined }] }))).status).toBe(400)
  })
})

describe('POST /api/checkout — maintenance guard', () => {
  beforeEach(resetFixtures)

  it('takes orders as usual while maintenance is off', async () => {
    const res = await POST(checkoutRequest({}))
    expect(res.status).toBe(200)
    expect(insertedOrder).not.toBeNull()
  })

  it('refuses a signed-in customer with 503 maintenance_mode and creates no order', async () => {
    maintenanceMode = true

    const res = await POST(checkoutRequest({}))

    expect(res.status).toBe(503)
    expect(await res.json()).toEqual({
      error: 'maintenance_mode',
      message: 'Store is currently under maintenance.',
    })
    expect(insertedOrder).toBeNull()
    expect(stripeSessionCreated).toBe(false)
  })

  it('refuses a signed-out guest the same way', async () => {
    maintenanceMode = true
    authEmail = null

    const res = await POST(checkoutRequest({}))

    expect(res.status).toBe(503)
    expect(insertedOrder).toBeNull()
  })

  it('lets a staff member test checkout while the shop is closed', async () => {
    maintenanceMode = true
    authEmail = 'admin@b.test'

    const res = await POST(checkoutRequest({}))

    expect(res.status).toBe(200)
    expect(insertedOrder).not.toBeNull()
  })

  it('refuses a customer whose email is not a staff row', async () => {
    maintenanceMode = true
    authEmail = 'someone@b.test'

    expect((await POST(checkoutRequest({}))).status).toBe(503)
  })
})

describe('POST /api/checkout — suspended accounts', () => {
  beforeEach(resetFixtures)

  it('refuses the order before it is saved or paid for', async () => {
    suspended = true
    const res = await POST(checkoutRequest({ customer_email: 'typed@b.test' }))
    expect(res.status).toBe(403)
    expect((await res.json()).error).toMatch(/call the shop/i)
    // Both the account and the email typed in, so signing out is no way round it.
    expect(suspensionChecks).toEqual([{ p_user_id: USER_ID, p_email: 'typed@b.test' }])
    expect(orderRows.size).toBe(0)
    expect(stripeSessionCreated).toBe(false)
  })

  it('checks a guest by email alone', async () => {
    authEmail = null
    await POST(checkoutRequest({ customer_email: 'typed@b.test' }))
    expect(suspensionChecks).toEqual([{ p_user_id: null, p_email: 'typed@b.test' }])
  })

  it('still takes orders when the check itself fails', async () => {
    suspended = 'broken'
    vi.spyOn(console, 'error').mockImplementation(() => {})
    expect((await POST(checkoutRequest({}))).status).toBe(200)
  })
})

describe('POST /api/checkout — Price Booster parity', () => {
  beforeEach(resetFixtures)
  const booster = (over: Partial<PriceBooster> = {}): PriceBooster => ({
    mode: 'all', enabled: true, adjustment_type: 'percent', amount: 10, include_options: false, include_deals: false,
    days: [], categories: [], products: [], per_product: false, ...over,
  })

  it('charges the boosted price the storefront showed, and snapshots it on the order', async () => {
    activeBooster = booster()
    const items = [{ ...CART[0], price: 11, totalPrice: 22 }]
    const res = await POST(checkoutRequest({ items }))

    expect(res.status).toBe(200)
    expect(insertedOrder!.total_amount).toBe(25) // 2 × £11 + £3 delivery
    expect(insertedOrderItems[0]).toMatchObject({ unit_price: 11 })
  })

  it('refuses the base price while a booster is on (never trusts the client)', async () => {
    activeBooster = booster()
    const res = await POST(checkoutRequest({}))
    expect(res.status).toBe(400)
    expect((await res.json()).error).toMatch(/Prices have changed/)
  })

  it('boosts options too when included', async () => {
    activeBooster = booster({ adjustment_type: 'fixed', amount: 0.5, include_options: true })
    const extras = [{ name: 'Coke', price: 2, category: 'drinks_regular' }]
    const items = [{ ...CART[0], quantity: 1, price: 12.5, totalPrice: 12.5, extras }]
    const res = await POST(checkoutRequest({ items }))
    expect(res.status).toBe(200)
    expect(insertedOrder!.total_amount).toBe(15.5)
  })

  it('a By Days booster on a different UK day leaves base prices', async () => {
    activeBooster = booster({ mode: 'days', days: [] })
    expect((await POST(checkoutRequest({}))).status).toBe(200)
  })
})

describe('POST /api/checkout — stores the delivery fee for refunds', () => {
  beforeEach(resetFixtures)

  it('a delivery order saves the fee it charged', async () => {
    const res = await POST(checkoutRequest({}))
    expect(res.status).toBe(200)
    expect(insertedOrder).toMatchObject({ order_type: 'delivery', delivery_fee: 3, total_amount: 23 })
  })

  it('a waived fee (free_delivery reward) is stored as 0', async () => {
    await POST(checkoutRequest({ reward_promotion_id: 'reward-1' }))
    expect(insertedOrder!.delivery_fee).toBe(0)
  })

  it('a collection order stores no fee, whatever the client sends', async () => {
    await POST(checkoutRequest({ order_type: 'pickup', delivery_fee: 3 }))
    expect(insertedOrder!.delivery_fee).toBe(0)
  })
})

describe('POST /api/checkout — order mode', () => {
  beforeEach(resetFixtures)

  it.each([
    ['both', 'delivery'], ['both', 'pickup'], ['delivery_only', 'delivery'], ['collection_only', 'pickup'],
  ])('%s takes a %s order', async (order_mode, order_type) => {
    orderMode = { order_mode }
    expect((await POST(checkoutRequest({ order_type }))).status).toBe(200)
    expect(insertedOrder!.order_type).toBe(order_type)
  })

  it.each([
    ['delivery_only', 'pickup', 'Collection is not available right now. Please choose Delivery.'],
    ['collection_only', 'delivery', 'Delivery is not available right now. Please choose Collection.'],
    ['disabled', 'delivery', 'Online ordering is paused right now. Please try again later.'],
    ['disabled', 'pickup', 'Online ordering is paused right now. Please try again later.'],
  ])('%s refuses a %s order before anything is created', async (order_mode, order_type, error) => {
    orderMode = { order_mode }
    const res = await POST(checkoutRequest({ order_type, reward_promotion_id: 'reward-1' }))
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error, code: 'order_mode' })
    expect(insertedOrder).toBeNull()
    expect(stripeSessionCreated).toBe(false)
    expect(balance).toBe(1000)
  })

  it('treats a request with no order type as a delivery', async () => {
    orderMode = { order_mode: 'collection_only' }
    expect((await POST(checkoutRequest({ order_type: undefined }))).status).toBe(400)
  })

  it('applies to scheduled orders too', async () => {
    orderMode = { order_mode: 'disabled' }
    const scheduled_for = new Date(Date.now() + 86_400_000).toISOString()
    expect(await (await POST(checkoutRequest({ scheduled_for }))).json()).toMatchObject({ code: 'order_mode' })
  })

  it('stays paused for a shop paused with the older switch', async () => {
    orderMode = { order_mode: 'both', is_accepting_orders: false }
    expect((await POST(checkoutRequest({}))).status).toBe(400)
  })

  it('refuses the order when the settings cannot be read', async () => {
    orderMode = null
    expect((await POST(checkoutRequest({}))).status).toBe(503)
    expect(insertedOrder).toBeNull()
  })
})

describe('POST /api/checkout — loyalty rates set by staff', () => {
  beforeEach(resetFixtures)

  it.each([
    ['the shop rate', { points_per_pound_earned: 7, points_per_pound_spent: 100 }, null, 140],
    ['the shop rate times the tier', { points_per_pound_earned: 7, points_per_pound_spent: 100 }, 'gold', 210],
    ['the default when the rates cannot be read', null, null, 200],
  ])('a £20 order earns %s', async (_name, set, tier, points) => {
    rates = set
    currentTierId = tier
    expect((await POST(checkoutRequest({}))).status).toBe(200)
    expect(orderUpdates).toContainEqual({ points_earned: points, points_redeemed: 0 })
  })

  it('records what a money-off reward cost at the rate, not its stored cost', async () => {
    rates = { points_per_pound_earned: 10, points_per_pound_spent: 120 }
    rewards['reward-1'] = makeReward({ discount_type: 'flat', discount_value: 5, points_cost: 50 })
    expect((await POST(checkoutRequest({ reward_promotion_id: 'reward-1' }))).status).toBe(200)
    expect(orderUpdates).toContainEqual({ points_earned: 200, points_redeemed: 600 })
    expect(balance).toBe(400)
  })
})
