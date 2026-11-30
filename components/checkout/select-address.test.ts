import { describe, it, expect } from 'vitest'
import { selectAddressContact } from './autofill'

/**
 * Switching to a saved pill must take that address's own recipient with it.
 *
 * Selecting "Work" after typing a name should not leave the old recipient in the form:
 * this is a deliberate switch, so the address's values replace them, and anything the
 * address does not name falls back to the account contact.
 */

const contact = { full_name: 'Jane Smith', phone: '07700 900000', email: 'jane@example.com' }

describe('selectAddressContact', () => {
  it("takes the address's own name and phone", () => {
    expect(selectAddressContact(contact, { recipient_name: 'Work Reception', phone: '01234 567890' }))
      .toEqual({ customerName: 'Work Reception', customerPhone: '01234 567890' })
  })

  it('falls back to the account contact for anything the address does not name', () => {
    expect(selectAddressContact(contact, { recipient_name: 'Work', phone: null }))
      .toEqual({ customerName: 'Work', customerPhone: '07700 900000' })
    expect(selectAddressContact(contact, { recipient_name: null, phone: null }))
      .toEqual({ customerName: 'Jane Smith', customerPhone: '07700 900000' })
  })

  it('returns blanks when neither the address nor the contact has a value', () => {
    expect(selectAddressContact({ full_name: null, phone: null, email: null }, { recipient_name: '  ', phone: '' }))
      .toEqual({ customerName: '', customerPhone: '' })
  })
})
