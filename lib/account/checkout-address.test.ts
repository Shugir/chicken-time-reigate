import { describe, it, expect } from 'vitest'
import { addressBookSaveFromOrder } from './checkout-address'

/**
 * What checkout writes to the customer's address book. This runs after the order exists
 * and must never throw into the payment path, so the shape and the guards are pinned here.
 */

const baseOrder = {
  order_id: 'order-1',
  order_type: 'delivery',
  customer_name: 'Jane Smith',
  customer_phone: '07700 900000',
  delivery_address: '12 Bell Street, Reigate, Surrey, RH2 9AE',
  delivery_postcode: 'rh29ae',
}

describe('addressBookSaveFromOrder', () => {
  it('turns a delivery order into an address', () => {
    const saved = addressBookSaveFromOrder(baseOrder)
    expect(saved).not.toBeNull()
    expect(saved!.address).toMatchObject({
      address_line1: '12 Bell Street',
      city: 'Reigate',
      county: 'Surrey',
      postcode: 'RH2 9AE',
    })
    expect(saved!.contact).toMatchObject({ full_name: 'Jane Smith', phone: '07700 900000' })
  })

  it('saves contact details but no address for a collection order', () => {
    const saved = addressBookSaveFromOrder({ ...baseOrder, order_type: 'pickup', delivery_address: null })
    expect(saved).not.toBeNull()
    expect(saved!.address).toBeNull()
    expect(saved!.contact.full_name).toBe('Jane Smith')
  })

  it('writes nothing when the order has no name, phone or address to save', () => {
    expect(addressBookSaveFromOrder({
      ...baseOrder, order_type: 'pickup', customer_name: null, customer_phone: null, delivery_address: null,
    })).toBeNull()
  })

  it('skips an address it cannot read confidently rather than inventing one', () => {
    // One segment is not an address: there is no town to file it against.
    const saved = addressBookSaveFromOrder({ ...baseOrder, delivery_address: '12 Bell Street', delivery_postcode: null })
    expect(saved?.address).toBeNull()
  })

  it('files an address whose postcode is inside the written address', () => {
    // Older orders may not carry delivery_postcode; the compound address still ends in it.
    const saved = addressBookSaveFromOrder({ ...baseOrder, delivery_postcode: null })
    expect(saved?.address).toMatchObject({ address_line1: '12 Bell Street', postcode: 'RH2 9AE' })
  })

  it('never overwrites a profile field with a blank', () => {
    const saved = addressBookSaveFromOrder({ ...baseOrder, customer_phone: '   ' })
    expect(saved!.contact.phone).toBeUndefined()
  })

  it('splits the last segment off as the postcode when only a compound address exists', () => {
    const saved = addressBookSaveFromOrder({ ...baseOrder, delivery_address: '9 High Street, Redhill, RH1 1AA', delivery_postcode: null })
    expect(saved?.address).toMatchObject({ address_line1: '9 High Street', city: 'Redhill', postcode: 'RH1 1AA' })
  })
})
