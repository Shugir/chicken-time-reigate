import { describe, it, expect } from 'vitest'
import { buildDriverOrderUpdate, buildKitchenDeliveryUpdate, buildDispatchActionUpdate } from './order-status'

describe('buildDriverOrderUpdate', () => {
  it('delivered: sets both delivery_status and status to delivered', () => {
    const update = buildDriverOrderUpdate('delivered')
    expect(update.status).toBe('delivered')
    expect(update.delivery_status).toBe('delivered')
  })

  it('return_to_kitchen: sets returned status, clears driver_id and resets stop_sequence', () => {
    const update = buildDriverOrderUpdate('return_to_kitchen')
    expect(update.status).toBe('returned')
    expect(update.delivery_status).toBe('returned')
    expect(update.driver_id).toBeNull()
    expect(update.stop_sequence).toBe(1)
  })
})

describe('buildKitchenDeliveryUpdate', () => {
  it('delivered: sets both delivery_status and status to delivered', () => {
    const update = buildKitchenDeliveryUpdate('delivered')
    expect(update.status).toBe('delivered')
    expect(update.delivery_status).toBe('delivered')
  })

  it('failed: sets both delivery_status and status to failed', () => {
    const update = buildKitchenDeliveryUpdate('failed')
    expect(update.status).toBe('failed')
    expect(update.delivery_status).toBe('failed')
  })

  it('failed with reason: includes failure_reason', () => {
    const update = buildKitchenDeliveryUpdate('failed', 'No answer')
    expect(update.failure_reason).toBe('No answer')
  })

  it('delivered: does not include failure_reason', () => {
    const update = buildKitchenDeliveryUpdate('delivered')
    expect(update.failure_reason).toBeUndefined()
  })
})

describe('buildDriverOrderUpdate - return_to_kitchen with reason', () => {
  it('return_to_kitchen with reason: includes return_reason in update', () => {
    const update = buildDriverOrderUpdate('return_to_kitchen', 'Damaged')
    expect(update.return_reason).toBe('Damaged')
  })

  it('return_to_kitchen without reason: does not include return_reason', () => {
    const update = buildDriverOrderUpdate('return_to_kitchen')
    expect(update.return_reason).toBeUndefined()
  })

  it('return_to_kitchen with reason: still sets returned status and clears driver fields', () => {
    const update = buildDriverOrderUpdate('return_to_kitchen', 'No Answer')
    expect(update.status).toBe('returned')
    expect(update.delivery_status).toBe('returned')
    expect(update.driver_id).toBeNull()
    expect(update.stop_sequence).toBe(1)
  })

  it('delivered: does not include return_reason even when reason passed', () => {
    const update = buildDriverOrderUpdate('delivered', 'irrelevant')
    expect(update.return_reason).toBeUndefined()
  })
})

describe('buildDispatchActionUpdate', () => {
  it('delivered: sets both delivery_status and status to delivered', () => {
    const update = buildDispatchActionUpdate('delivered')
    expect(update.status).toBe('delivered')
    expect(update.delivery_status).toBe('delivered')
  })

  it('failed: sets both delivery_status and status to failed', () => {
    const update = buildDispatchActionUpdate('failed')
    expect(update.status).toBe('failed')
    expect(update.delivery_status).toBe('failed')
  })

  it('failed: uses provided failure_reason', () => {
    const update = buildDispatchActionUpdate('failed', 'Wrong address')
    expect(update.failure_reason).toBe('Wrong address')
  })

  it('failed: defaults failure_reason to Unknown when not provided', () => {
    const update = buildDispatchActionUpdate('failed')
    expect(update.failure_reason).toBe('Unknown')
  })

  it('send_back: resets to preparing and clears driver assignment', () => {
    const update = buildDispatchActionUpdate('send_back')
    expect(update.status).toBe('preparing')
    expect(update.delivery_status).toBeNull()
    expect(update.driver_id).toBeNull()
    expect(update.stop_sequence).toBe(1)
  })
})

import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { buildDriverRefuseUpdate, REFUSE_REASON_MAX } from './order-status'
import { needsDriver } from './admin/pipeline'

describe('buildDriverRefuseUpdate', () => {
  const now = new Date('2026-12-10T12:00:00.000Z')

  it('unassigns the driver and puts the order back in the Dispatch inbox', () => {
    const order = { status: 'dispatched', order_type: 'delivery', driver_id: 'd1', delivery_status: 'out_for_delivery' }
    const after = { ...order, ...buildDriverRefuseUpdate('d1', 'Too far', now) } as typeof order
    expect(after.driver_id).toBeNull()
    expect(after.status).toBe('ready')
    expect(after.delivery_status).toBeNull()
    expect(needsDriver(after)).toBe(true)
  })

  it('records who refused, why and when', () => {
    expect(buildDriverRefuseUpdate('d1', '  Vehicle issue ', now)).toMatchObject({
      refused_by_driver_id: 'd1', refused_reason: 'Vehicle issue', refused_at: '2026-12-10T12:00:00.000Z',
    })
  })

  it('treats a blank reason as none and caps a long one', () => {
    expect(buildDriverRefuseUpdate('d1', '   ', now).refused_reason).toBeNull()
    expect(buildDriverRefuseUpdate('d1', undefined, now).refused_reason).toBeNull()
    expect(String(buildDriverRefuseUpdate('d1', 'x'.repeat(500), now).refused_reason)).toHaveLength(REFUSE_REASON_MAX)
  })
})

describe('orders.delivery_status check constraint', () => {
  // Root cause of the dead driver buttons: the app wrote values the database check rejected.
  it('allows every delivery_status the app writes', () => {
    const dir = join(process.cwd(), 'supabase', 'migrations')
    const latest = readdirSync(dir).filter((f) => f.endsWith('.sql')).sort().reverse()
      .map((f) => readFileSync(join(dir, f), 'utf8'))
      .find((sql) => /orders_delivery_status_check check/i.test(sql))
    const allowed = [...(latest?.match(/delivery_status in \(([^)]*)\)/i)?.[1] ?? '').matchAll(/'([^']+)'/g)].map((m) => m[1])

    const written = [
      buildDriverOrderUpdate('delivered'), buildDriverOrderUpdate('return_to_kitchen'),
      buildKitchenDeliveryUpdate('delivered'), buildKitchenDeliveryUpdate('failed'),
      ...(['delivered', 'failed', 'send_back', 'remake', 'cancel', 'hold'] as const).map((a) => buildDispatchActionUpdate(a)),
      buildDriverRefuseUpdate('d1', undefined, new Date()),
    ].map((u) => u.delivery_status).filter((v): v is string => typeof v === 'string')

    for (const v of new Set([...written, 'out_for_delivery'])) expect(allowed, v).toContain(v)
  })
})
