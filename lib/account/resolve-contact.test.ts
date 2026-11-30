import { describe, it, expect } from 'vitest'
import { resolveContact, resolveAddressContact } from './resolve-contact'

/**
 * Who the food is for and what number to call.
 *
 * Name and phone were blank on /checkout even though the customer had a name on file,
 * because the endpoint read `profiles` alone and gave up. Each value now walks a chain
 * and takes the first thing that exists, so a missing profile column no longer hides a
 * name that is already known elsewhere.
 */

const empty = { full_name: null, phone: null, email: null }

describe('resolveContact', () => {
  it('takes the values from the profile when they are there', () => {
    expect(resolveContact({
      profile: { full_name: 'Jane Smith', phone: '07700 900000' },
      metadata: { full_name: 'Jane', phone: '07000000000' },
      lastOrder: { customer_name: 'J. Smith', customer_phone: '07111111111' },
      email: 'jane@example.com',
    })).toEqual({ full_name: 'Jane Smith', phone: '07700 900000', email: 'jane@example.com' })
  })

  it('falls back to the sign-up metadata when the profile has no name or phone', () => {
    expect(resolveContact({
      profile: { full_name: null, phone: null },
      metadata: { full_name: 'Jane Smith', phone: '07700 900000' },
      lastOrder: { customer_name: 'J. Smith', customer_phone: '07111111111' },
      email: 'jane@example.com',
    })).toEqual({ full_name: 'Jane Smith', phone: '07700 900000', email: 'jane@example.com' })
  })

  it('falls back to the last order when neither profile nor metadata has them', () => {
    expect(resolveContact({
      profile: { full_name: null, phone: null },
      metadata: {},
      lastOrder: { customer_name: 'Jane Smith', customer_phone: '07700 900000' },
      email: null,
    })).toEqual({ full_name: 'Jane Smith', phone: '07700 900000', email: null })
  })

  it('resolves each field independently', () => {
    // A name on the profile but no phone there, and a phone on the last order.
    expect(resolveContact({
      profile: { full_name: 'Jane Smith', phone: null },
      metadata: {},
      lastOrder: { customer_name: 'Someone Else', customer_phone: '07700 900000' },
      email: null,
    })).toEqual({ full_name: 'Jane Smith', phone: '07700 900000', email: null })
  })

  it('treats whitespace as missing rather than taking it as the answer', () => {
    expect(resolveContact({
      profile: { full_name: '   ', phone: '' },
      metadata: { full_name: 'Jane Smith' },
      lastOrder: null,
      email: null,
    }).full_name).toBe('Jane Smith')
  })

  it('returns nulls, never the string "undefined", when nothing is known', () => {
    expect(resolveContact({ profile: null, metadata: null, lastOrder: null, email: null })).toEqual(empty)
  })

  it('reads the Google/OAuth "name" key as well as full_name', () => {
    expect(resolveContact({ profile: null, metadata: { name: 'Jane Smith' }, lastOrder: null, email: null }).full_name)
      .toBe('Jane Smith')
  })
})

describe('resolveAddressContact', () => {
  const contact = { full_name: 'Jane Smith', phone: '07700 900000', email: 'jane@example.com' }

  it('uses the saved address when it names its own recipient', () => {
    expect(resolveAddressContact(contact, { recipient_name: 'Work Reception', phone: '01234 567890' }))
      .toEqual({ full_name: 'Work Reception', phone: '01234 567890' })
  })

  it.each([
    null,
    undefined,
    { recipient_name: '  ', phone: '' },
  ])('falls back to the profile contact when the address holds no name or phone (%o)', (address) => {
    expect(resolveAddressContact(contact, address)).toEqual({ full_name: 'Jane Smith', phone: '07700 900000' })
  })

  it('fills each field separately: a named address with no phone keeps the profile phone', () => {
    expect(resolveAddressContact(contact, { recipient_name: 'Work', phone: null }))
      .toEqual({ full_name: 'Work', phone: '07700 900000' })
  })

  it('returns blanks, not nulls, for the controlled checkout inputs', () => {
    expect(resolveAddressContact(empty, null)).toEqual({ full_name: '', phone: '' })
  })
})
