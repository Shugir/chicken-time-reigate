import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

type Row = { endpoint: string; p256dh: string; auth: string; role: string; driver_id?: string | null; order_id?: string | null }
let rows: Row[] = []
const deleted: string[][] = []
const sendNotification = vi.fn()

vi.mock('web-push', () => ({ default: { sendNotification: (...a: unknown[]) => sendNotification(...a) } }))

// A tiny query builder over `rows`: select().in().eq() filters, delete().in() records.
vi.mock('@/lib/supabase-admin', () => ({
  supabaseAdmin: {
    from: () => {
      const filters: [string, string, unknown][] = []
      let mode: 'select' | 'delete' = 'select'
      const q: Record<string, unknown> = {
        select: () => q,
        delete: () => { mode = 'delete'; return q },
        in: (col: string, vals: unknown[]) => { filters.push(['in', col, vals]); return q },
        eq: (col: string, val: unknown) => { filters.push(['eq', col, val]); return q },
        then: (resolve: (v: unknown) => unknown) => {
          if (mode === 'delete') {
            deleted.push(filters[0][2] as string[])
            return Promise.resolve({ error: null }).then(resolve)
          }
          const data = rows.filter((r) => filters.every(([op, col, v]) =>
            op === 'in' ? (v as unknown[]).includes((r as Record<string, unknown>)[col]) : (r as Record<string, unknown>)[col] === v))
          return Promise.resolve({ data, error: null }).then(resolve)
        },
      }
      return q
    },
  },
}))

import {
  isWebPushConfigured, notifyCustomerOrderStatus, notifyDriverAssigned, notifyStaffNewOrder, schedulePush, vapidPublicKey,
} from './web-push'

const row = (endpoint: string, role: string, extra: Partial<Row> = {}): Row =>
  ({ endpoint: `https://fcm.googleapis.com/fcm/send/${endpoint}`, p256dh: 'p', auth: 'a', role, ...extra })
const sentTo = () => sendNotification.mock.calls.map((c) => (c[0] as { endpoint: string }).endpoint.split('/').pop())
const payloadFor = (name: string) => JSON.parse(sendNotification.mock.calls.find((c) => (c[0] as { endpoint: string }).endpoint.endsWith(`/${name}`))![1] as string)

const ORDER = { id: '11111111-2222-3333-4444-5555abcdef12', total_amount: 18, order_type: 'delivery' }

beforeEach(() => {
  rows = [
    row('admin1', 'admin'),
    row('kitchen1', 'kitchen'),
    row('driverA', 'driver', { driver_id: 'drv-a' }),
    row('driverB', 'driver', { driver_id: 'drv-b' }),
    row('cust1', 'customer', { order_id: ORDER.id }),
    row('custOther', 'customer', { order_id: 'other-order' }),
  ]
  deleted.length = 0
  sendNotification.mockReset().mockResolvedValue({ statusCode: 201 })
  vi.stubEnv('NEXT_PUBLIC_VAPID_PUBLIC_KEY', 'BPublicKey')
  vi.stubEnv('VAPID_PRIVATE_KEY', 'private-key')
  vi.stubEnv('VAPID_SUBJECT', '')
})
afterEach(() => { vi.unstubAllEnvs() })

describe('configuration', () => {
  it('reads the VAPID keys and never exposes the private one', () => {
    expect(isWebPushConfigured()).toBe(true)
    expect(vapidPublicKey()).toBe('BPublicKey')
  })

  it('is a quiet no-op without keys', async () => {
    vi.stubEnv('VAPID_PRIVATE_KEY', '')
    expect(isWebPushConfigured()).toBe(false)
    expect(vapidPublicKey()).toBeNull()
    await expect(notifyStaffNewOrder(ORDER)).resolves.toEqual({ sent: 0, removed: 0, failed: 0 })
    expect(sendNotification).not.toHaveBeenCalled()
  })

  it('defaults the subject to the orders mailbox', async () => {
    await notifyStaffNewOrder(ORDER)
    expect(sendNotification.mock.calls[0][2]).toMatchObject({
      vapidDetails: { subject: 'mailto:orders@newchickentime.com', publicKey: 'BPublicKey', privateKey: 'private-key' },
    })
  })
})

describe('notifyStaffNewOrder', () => {
  it('reaches every admin and kitchen device, each opening its own app', async () => {
    const r = await notifyStaffNewOrder(ORDER)
    expect(sentTo().sort()).toEqual(['admin1', 'kitchen1'])
    expect(r.sent).toBe(2)
    expect(payloadFor('kitchen1')).toMatchObject({ title: 'New order #CDEF12', body: 'Delivery · £18.00', url: '/ops?view=kitchen' })
    expect(payloadFor('admin1').url).toBe('/admin/redirect')
    expect(payloadFor('kitchen1').icon).toContain('/api/pwa-icon?app=kitchen')
  })
})

describe('notifyDriverAssigned', () => {
  it('reaches only the assigned driver', async () => {
    await notifyDriverAssigned('drv-a', { id: ORDER.id })
    expect(sentTo()).toEqual(['driverA'])
    expect(payloadFor('driverA').url).toBe('/driver/dashboard')
  })
})

describe('notifyCustomerOrderStatus', () => {
  it('reaches only that order’s customer devices, on key steps', async () => {
    await notifyCustomerOrderStatus(ORDER.id, 'dispatched')
    expect(sentTo()).toEqual(['cust1'])
    expect(payloadFor('cust1')).toMatchObject({ title: 'On its way', url: `/track/${ORDER.id}` })
  })

  it('sends nothing for statuses the customer does not hear about', async () => {
    await notifyCustomerOrderStatus(ORDER.id, 'returned')
    expect(sendNotification).not.toHaveBeenCalled()
  })
})

describe('stale subscriptions', () => {
  it('deletes rows the push service reports 404 or 410 Gone, keeps other failures', async () => {
    sendNotification.mockImplementation(async (sub: { endpoint: string }) => {
      if (sub.endpoint.endsWith('/admin1')) throw Object.assign(new Error('Gone'), { statusCode: 410 })
      if (sub.endpoint.endsWith('/kitchen1')) throw Object.assign(new Error('Server'), { statusCode: 500 })
      return { statusCode: 201 }
    })
    const r = await notifyStaffNewOrder(ORDER)
    expect(r).toEqual({ sent: 0, removed: 1, failed: 1 })
    expect(deleted).toEqual([['https://fcm.googleapis.com/fcm/send/admin1']])
  })
})

describe('never throws', () => {
  it('swallows a push library that throws synchronously', async () => {
    sendNotification.mockImplementation(() => { throw new Error('boom') })
    await expect(notifyCustomerOrderStatus(ORDER.id, 'ready')).resolves.toBeDefined()
  })

  it('schedulePush runs detached outside a request and swallows rejection', async () => {
    const task = vi.fn(async () => { throw new Error('push down') })
    expect(() => schedulePush(task)).not.toThrow()
    await new Promise((r) => setTimeout(r, 0))
    expect(task).toHaveBeenCalled()
  })
})
