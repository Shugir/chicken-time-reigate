import { describe, it, expect, vi } from 'vitest'

vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: {} }))
vi.mock('@/lib/get-user-permissions', () => ({
  getUserPermissions: vi.fn(),
  hasPermission: vi.fn(),
}))

import { validateConfig } from './route'

const bundle = (extra: Record<string, unknown> = {}) => ({
  groups: [{ label: 'Main', min_qty: 1, max_qty: 1, item_ids: ['a'] }],
  price: 9.99,
  ...extra,
})

describe('validateConfig bundle upgrades', () => {
  it('passes without upgrades', () => {
    expect(validateConfig('bundle', bundle())).toBeNull()
  })

  it('passes with valid upgrades', () => {
    expect(validateConfig('bundle', bundle({ upgrades: { label: 'Make it a meal', item_ids: ['x', 'y'] } }))).toBeNull()
  })

  it('passes with upgrades and no label', () => {
    expect(validateConfig('bundle', bundle({ upgrades: { item_ids: [] } }))).toBeNull()
  })

  it('rejects upgrades that is not an object', () => {
    expect(validateConfig('bundle', bundle({ upgrades: 'x' }))).toEqual(expect.any(String))
    expect(validateConfig('bundle', bundle({ upgrades: ['x'] }))).toEqual(expect.any(String))
    expect(validateConfig('bundle', bundle({ upgrades: null }))).toEqual(expect.any(String))
  })

  it('rejects item_ids that is not an array', () => {
    expect(validateConfig('bundle', bundle({ upgrades: { item_ids: 'x' } }))).toEqual(expect.any(String))
    expect(validateConfig('bundle', bundle({ upgrades: {} }))).toEqual(expect.any(String))
  })

  it('rejects non-string ids', () => {
    expect(validateConfig('bundle', bundle({ upgrades: { item_ids: ['x', 5] } }))).toEqual(expect.any(String))
  })

  it('rejects more than 30 ids', () => {
    const ids = Array.from({ length: 31 }, (_, i) => `id${i}`)
    expect(validateConfig('bundle', bundle({ upgrades: { item_ids: ids } }))).toEqual(expect.any(String))
    expect(validateConfig('bundle', bundle({ upgrades: { item_ids: ids.slice(0, 30) } }))).toBeNull()
  })

  it('rejects a label over 60 chars or not a string', () => {
    expect(validateConfig('bundle', bundle({ upgrades: { label: 'x'.repeat(61), item_ids: ['a'] } }))).toEqual(expect.any(String))
    expect(validateConfig('bundle', bundle({ upgrades: { label: 5, item_ids: ['a'] } }))).toEqual(expect.any(String))
    expect(validateConfig('bundle', bundle({ upgrades: { label: 'x'.repeat(60), item_ids: ['a'] } }))).toBeNull()
  })
})

describe('validateConfig bundle slot quantities', () => {
  const withSlot = (slot: Record<string, unknown>) =>
    ({ groups: [{ label: 'Chicken', item_ids: ['a'], ...slot }], price: 15.99, price_type: 'fixed' })

  it('accepts a slot whose max_qty equals min_qty', () => {
    expect(validateConfig('bundle', withSlot({ min_qty: 6, max_qty: 6 }))).toBeNull()
  })

  it('rejects a slot whose max_qty exceeds min_qty', () => {
    // min 1 / max 6 saved as a "6 + 3" bucket: the engine matches one unit against the
    // bundle price, savings go negative, and the deal silently never applies.
    expect(validateConfig('bundle', withSlot({ min_qty: 1, max_qty: 6 }))).toEqual(expect.any(String))
  })

  it('rejects a slot whose max_qty is below min_qty', () => {
    expect(validateConfig('bundle', withSlot({ min_qty: 4, max_qty: 2 }))).toEqual(expect.any(String))
  })
})
