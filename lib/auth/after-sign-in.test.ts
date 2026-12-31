import { describe, it, expect } from 'vitest'
import { afterSignIn, staffAppOf } from './after-sign-in'

const owner = { isStaff: true, isDriver: false }
const driver = { isStaff: true, isDriver: true }
const customer = { isStaff: false, isDriver: false }

describe('staffAppOf', () => {
  it.each([
    ['/ops?source=pwa', 'kitchen'], ['/kitchen', 'kitchen'], ['/admin?source=pwa', 'admin'], ['/admin/orders', 'admin'],
    ['/driver/dashboard', 'driver'], ['/account', null], ['/deals', null], ['/opsx', null], ['/constructor', null],
    ['/admin/../deals', null], [null, null],
  ])('%s is %s', (next, app) => expect(staffAppOf(next)).toBe(app))
})

describe('afterSignIn', () => {
  it('returns staff to the app they opened, whoever they are', () => {
    for (const who of [owner, driver]) for (const installed of [true, false]) {
      expect(afterSignIn({ ...who, installed, next: '/ops?source=pwa' })).toBe('/ops?source=pwa')
      expect(afterSignIn({ ...who, installed, next: '/driver?source=pwa' })).toBe('/driver?source=pwa')
      expect(afterSignIn({ ...who, installed, next: '/admin/orders' })).toBe('/admin/orders')
    }
  })

  it('opens the admin app on the first page the person may see', () => {
    expect(afterSignIn({ ...owner, next: '/admin?source=pwa' })).toBe('/admin/redirect')
    expect(afterSignIn({ ...owner, next: '/admin' })).toBe('/admin/redirect')
  })

  it('keeps staff on the public pages in the installed customer app', () => {
    expect(afterSignIn({ ...owner, installed: true, next: null })).toBe('/account')
    expect(afterSignIn({ ...driver, installed: true, next: '/checkout' })).toBe('/checkout')
  })

  it('still sends staff to their own area from the website in a browser', () => {
    expect(afterSignIn({ ...owner, next: null })).toBe('/admin/redirect')
    expect(afterSignIn({ ...owner, next: '/checkout' })).toBe('/admin/redirect')
    expect(afterSignIn({ ...driver, next: null })).toBe('/driver/dashboard')
  })

  it('never sends a customer into a staff area', () => {
    expect(afterSignIn({ ...customer, next: '/ops?source=pwa' })).toBe('/account')
    expect(afterSignIn({ ...customer, next: '/order/customize/a' })).toBe('/order/customize/a')
    expect(afterSignIn({ ...customer, next: null })).toBe('/account')
  })
})
