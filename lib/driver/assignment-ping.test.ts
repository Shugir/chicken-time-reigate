import { describe, it, expect, vi, beforeEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const sent: { topic: string; event: string }[] = []
let fail = false
vi.mock('@/lib/supabase-admin', () => ({
  supabaseAdmin: {
    channel: (topic: string) => ({
      httpSend: async (event: string) => { if (fail) throw new Error('down'); sent.push({ topic, event }); return { success: true } },
    }),
    removeChannel: async () => 'ok',
  },
}))

import { pingDrivers } from './assignment-ping'
import { ASSIGNMENT_EVENT, driverTopic, newAssignmentBanner } from './alerts'

beforeEach(() => { sent.length = 0; fail = false })

describe('pingDrivers', () => {
  it("pings each affected driver's board topic once, skipping nulls", async () => {
    await pingDrivers(['d1', null, 'd2', 'd1', undefined])
    expect(sent).toEqual([
      { topic: driverTopic('d1'), event: ASSIGNMENT_EVENT },
      { topic: driverTopic('d2'), event: ASSIGNMENT_EVENT },
    ])
  })
  it('the board subscribes to the same topic the server pings', () => {
    expect(driverTopic('d1')).toBe('driver-orders-d1')
  })
  it('a realtime outage never fails the assignment', async () => {
    fail = true
    await expect(pingDrivers(['d1'])).resolves.toBeUndefined()
  })
})

describe('newAssignmentBanner', () => {
  it('names the new orders by short ref, capped for a phone', () => {
    expect(newAssignmentBanner([])).toBe('')
    expect(newAssignmentBanner(['aaaa-000000e470a1'])).toBe('New delivery assigned — #E470A1')
    expect(newAssignmentBanner(['x-111111', 'x-222222', 'x-333333', 'x-444444', 'x-555555']))
      .toBe('New deliveries assigned — #111111, #222222, #333333 +2')
  })
})

describe('driver board wiring', () => {
  const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8')
  it('the board refetches on the server ping, not only on postgres changes', () => {
    expect(read('app/driver/dashboard/page.tsx')).toContain(".on('broadcast', { event: ASSIGNMENT_EVENT }")
  })
  it('both assignment routes ping the drivers they touch', () => {
    const transitions = read('lib/orders/transitions.ts')
    expect(transitions).toContain('await pingDrivers(affected)')
    expect(transitions).toContain('pingDrivers([oldDriverId, driver_id])')
    expect(read('app/api/admin/dispatch/route.ts')).toContain('return updateFromDispatch(')
    expect(read('app/api/kitchen/orders/[id]/route.ts')).toContain('return updateFromKitchen(')
  })
  it('every wake-up resyncs: hidden forgets the last visible, and focus resyncs', () => {
    const hook = read('lib/ops/use-ops-keep-alive.ts')
    expect(hook).toMatch(/visibilityState === 'hidden'\) \{[\s\S]*?lastEventRef\.current = null/)
    expect(hook).toContain("window.addEventListener('focus', onFocus)")
  })
})
