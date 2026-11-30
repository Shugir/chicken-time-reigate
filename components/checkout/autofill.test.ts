import { describe, it, expect } from 'vitest'
import { autofillFields, type AutofillTargets } from './autofill'

/**
 * The checkout fills itself in once the saved details arrive, but a customer who has
 * already started typing must never have their words replaced. Each field is decided on
 * its own: the name may be empty (fill it) while the phone is half-typed (leave it).
 */

const empty: AutofillTargets = {
  customerName: '',
  customerPhone: '',
  customerEmail: '',
  postcode: '',
  addressLine1: '',
  city: '',
  county: '',
  customerNotes: '',
}

describe('autofillFields', () => {
  it('fills every empty field from the saved address and profile', () => {
    const patch = autofillFields(empty, {
      contact: { full_name: 'Jane Smith', phone: '07700 900000', email: 'jane@example.com' },
      address: {
        address_line1: '12 Bell Street',
        city: 'Reigate',
        county: 'Surrey',
        postcode: 'RH2 9AE',
        delivery_notes: 'Leave at the door',
      },
    })

    expect(patch).toEqual({
      customerName: 'Jane Smith',
      customerPhone: '07700 900000',
      customerEmail: 'jane@example.com',
      postcode: 'RH2 9AE',
      addressLine1: '12 Bell Street',
      city: 'Reigate',
      county: 'Surrey',
      customerNotes: 'Leave at the door',
    })
  })

  it('never overwrites a field the customer has already typed in', () => {
    const typed = { ...empty, customerPhone: '0799', addressLine1: 'Flat 3' }
    const patch = autofillFields(typed, {
      contact: { full_name: 'Jane Smith', phone: '07700 900000', email: 'jane@example.com' },
      address: { address_line1: '12 Bell Street', city: 'Reigate', county: null, postcode: 'RH2 9AE', delivery_notes: null },
    })

    // Untouched fields still fill; the two the customer started are left alone.
    expect(patch.customerName).toBe('Jane Smith')
    expect(patch).not.toHaveProperty('customerPhone')
    expect(patch).not.toHaveProperty('addressLine1')
  })

  it('treats whitespace as empty, so a stray space does not block the fill', () => {
    const patch = autofillFields({ ...empty, customerName: '   ' }, {
      contact: { full_name: 'Jane Smith', phone: null, email: null },
      address: null,
    })
    expect(patch.customerName).toBe('Jane Smith')
  })

  it('fills nothing when there is no saved address or contact', () => {
    expect(autofillFields(empty, { contact: null, address: null })).toEqual({})
  })

  it('leaves the kitchen note alone when the saved address has none', () => {
    const patch = autofillFields(empty, {
      contact: null,
      address: { address_line1: '1 High St', city: 'Reigate', county: null, postcode: 'RH2 9AE', delivery_notes: null },
    })
    expect(patch).not.toHaveProperty('customerNotes')
  })

  it('does not fill a blank saved value over an empty field', () => {
    const patch = autofillFields(empty, {
      contact: { full_name: '', phone: '   ', email: null },
      address: null,
    })
    expect(patch).toEqual({})
  })

  it("prefers the saved address's own recipient for name and phone", () => {
    const patch = autofillFields(empty, {
      contact: { full_name: 'Jane Smith', phone: '07700 900000', email: 'jane@example.com' },
      address: {
        address_line1: '9 High Street', city: 'Redhill', county: null, postcode: 'RH1 1AA', delivery_notes: null,
        recipient_name: 'Work Reception', phone: '01234 567890',
      },
    })
    expect(patch.customerName).toBe('Work Reception')
    expect(patch.customerPhone).toBe('01234 567890')
  })

  it('fills the profile phone when the saved address names no phone', () => {
    const patch = autofillFields(empty, {
      contact: { full_name: 'Jane Smith', phone: '07700 900000', email: null },
      address: { address_line1: '1 High St', city: 'Reigate', county: null, postcode: 'RH2 9AE', delivery_notes: null, recipient_name: 'Jane Smith', phone: null },
    })
    expect(patch.customerPhone).toBe('07700 900000')
  })
})
