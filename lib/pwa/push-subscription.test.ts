import { describe, it, expect } from 'vitest'
import {
  customerStatusMessage,
  driverAssignedMessage,
  isAllowedPushEndpoint,
  orderAcceptsCustomerPush,
  parsePushSubscription,
  staffNewOrderMessage,
} from './push-subscription'

const KEYS = { p256dh: 'BOr2_abc-DEF123', auth: 'aBc-_123' }

describe('push endpoints', () => {
  it('accepts the real browser push services', () => {
    for (const e of [
      'https://fcm.googleapis.com/fcm/send/abc',
      'https://updates.push.services.mozilla.com/wpush/v2/abc',
      'https://web.push.apple.com/QGx',
      'https://db5p.notify.windows.com/w/?token=x',
    ]) expect(isAllowedPushEndpoint(e), e).toBe(true)
  })

  it('refuses anything the server should not POST to', () => {
    for (const e of [
      'http://fcm.googleapis.com/fcm/send/abc',
      'https://169.254.169.254/latest',
      'https://localhost/x',
      'https://evil.com/fcm.googleapis.com',
      'https://fcm.googleapis.com.evil.com/x',
      'https://user:pw@fcm.googleapis.com/x',
      'https://fcm.googleapis.com:8443/x',
      'not a url',
      42,
    ]) expect(isAllowedPushEndpoint(e), String(e)).toBe(false)
  })

  it('parses a PushSubscription JSON and rejects malformed keys', () => {
    expect(parsePushSubscription({ endpoint: 'https://fcm.googleapis.com/fcm/send/a', keys: KEYS }))
      .toEqual({ endpoint: 'https://fcm.googleapis.com/fcm/send/a', ...KEYS })
    expect(parsePushSubscription({ endpoint: 'https://fcm.googleapis.com/fcm/send/a', keys: { p256dh: 'a b', auth: 'x' } })).toBeNull()
    expect(parsePushSubscription({ endpoint: 'https://fcm.googleapis.com/fcm/send/a' })).toBeNull()
    expect(parsePushSubscription(null)).toBeNull()
  })
})

describe('alert text', () => {
  const ID = '11111111-2222-3333-4444-5555abcdef12'

  it('tells the customer about the key steps only, linking to their tracking page', () => {
    for (const s of ['confirmed', 'preparing', 'ready', 'dispatched', 'out_for_delivery', 'delivered']) {
      const m = customerStatusMessage(ID, s)
      expect(m, s).not.toBeNull()
      expect(m?.url).toBe(`/track/${ID}`)
      expect(m?.body).toContain('#CDEF12')
    }
    for (const s of ['pending', 'pending_approval', 'returned', 'cancelled', 'failed']) {
      expect(customerStatusMessage(ID, s), s).toBeNull()
    }
  })

  it('new-order alert carries ref, total and type, and opens the right app', () => {
    const k = staffNewOrderMessage({ id: ID, total_amount: '23.5', order_type: 'delivery' }, 'kitchen')
    expect(k).toMatchObject({ title: 'New order #CDEF12', body: 'Delivery · £23.50', url: '/ops?view=kitchen' })
    const a = staffNewOrderMessage({ id: ID, total_amount: 9, order_type: 'pickup' }, 'admin')
    expect(a).toMatchObject({ body: 'Collection · £9.00', url: '/admin/redirect' })
  })

  it('driver alert opens the driver app', () => {
    expect(driverAssignedMessage({ id: ID, delivery_postcode: 'rh2 9aa' }))
      .toMatchObject({ body: '#CDEF12 to RH2 9AA', url: '/driver/dashboard' })
  })

  it('finished orders take no new customer subscriptions', () => {
    expect(orderAcceptsCustomerPush('preparing')).toBe(true)
    expect(orderAcceptsCustomerPush('delivered')).toBe(false)
    expect(orderAcceptsCustomerPush('cancelled')).toBe(false)
    expect(orderAcceptsCustomerPush(null)).toBe(false)
  })
})
