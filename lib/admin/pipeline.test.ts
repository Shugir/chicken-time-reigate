import { describe, it, expect } from 'vitest'
import { countPipeline } from './pipeline'

describe('countPipeline', () => {
  it('counts an authorised order awaiting the shop under pending_approval', () => {
    expect(countPipeline([{ status: 'pending_approval' }]).pending_approval).toBe(1)
  })

  it('does not count an unpaid checkout as a decision waiting for the shop', () => {
    // `pending` is an abandoned checkout whose card was never authorised; the kitchen
    // does not show it, so the dashboard must not claim it is waiting either.
    expect(countPipeline([{ status: 'pending' }]).pending_approval).toBe(0)
  })

  it('counts one order per status across a mixed queue', () => {
    const counts = countPipeline([
      { status: 'pending_approval' },
      { status: 'preparing' },
      { status: 'ready' },
      { status: 'dispatched' },
      { status: 'delivered' },
    ])
    expect(counts).toEqual({
      pending_approval: 1,
      preparing: 1,
      ready: 1,
      dispatched: 1,
      delivered: 1,
      failed: 0,
    })
  })

  it('ignores a status the pipeline does not track', () => {
    expect(countPipeline([{ status: 'cancelled' }]).pending_approval).toBe(0)
  })
})
