// What a completed checkout saves to the customer's address book.
//
// The order row carries the address as one human string ("12 Bell Street, Reigate,
// Surrey, RH2 9AE") because that is what the driver needs to read. The address book needs
// it split, so this turns the order into the same structured shape the API accepts.
//
// Pure: the route decides whether and when to write. No field is ever saved blank — a
// checkout with no phone must not wipe the phone the customer saved earlier.

import { cleanText, normalizePostcode } from './address-book'

export interface CheckoutOrderForAddress {
  order_id: string
  order_type: string
  customer_name: string | null
  customer_phone: string | null
  delivery_address: string | null
  delivery_postcode: string | null
}

export interface AddressBookSave {
  contact: { full_name?: string; phone?: string }
  address: {
    recipient_name: string | null
    phone: string | null
    address_line1: string
    address_line2: string | null
    city: string
    county: string | null
    postcode: string
  } | null
}

/**
 * Splits "12 Bell Street, Reigate, Surrey, RH2 9AE" into line 1, town, county and
 * postcode. Anything it cannot read with confidence yields null: an address the customer
 * would have to correct is worse than no saved address.
 */
export function parseDeliveryAddress(compound: string): Omit<NonNullable<AddressBookSave['address']>, 'recipient_name' | 'phone'> | null {
  const parts = compound.split(',').map((p) => p.trim()).filter(Boolean)
  if (parts.length < 2) return null

  const last = parts[parts.length - 1]
  const isPostcode = /^[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}$/i.test(last.replace(/\s+/g, ' ').trim())
  const postcode = isPostcode ? normalizePostcode(last) : null
  const rest = isPostcode ? parts.slice(0, -1) : parts
  if (!postcode || rest.length < 2) return null

  const line1 = rest[0]
  // Town is the second segment; anything between town and postcode is the county.
  const city = rest[1]
  const county = rest.length > 3 ? rest.slice(2, -1).join(', ') : rest[2] ?? null

  if (!line1 || !city) return null
  return { address_line1: line1, address_line2: null, city, county: county ?? null, postcode }
}

export function addressBookSaveFromOrder(order: CheckoutOrderForAddress): AddressBookSave | null {
  const fullName = cleanText(order.customer_name)
  const phone = cleanText(order.customer_phone)
  const contact: AddressBookSave['contact'] = {}
  if (fullName) contact.full_name = fullName
  if (phone) contact.phone = phone

  // Only a delivery order has somewhere to deliver to.
  let address: AddressBookSave['address'] = null
  if (order.order_type !== 'pickup') {
    const compound = cleanText(order.delivery_address)
    const explicitPostcode = cleanText(order.delivery_postcode)
    let parsed = compound ? parseDeliveryAddress(compound) : null

    if (parsed && explicitPostcode) {
      parsed = { ...parsed, postcode: normalizePostcode(explicitPostcode) }
    }

    // A compound address that ends in its postcode is the normal case. If the row only
    // has the postcode (an older order), there is nothing to file.
    if (!parsed && compound && explicitPostcode) {
      const parts = compound.split(',').map((p) => p.trim()).filter(Boolean)
      if (parts.length >= 2) {
        address = {
          recipient_name: fullName ?? null,
          phone: phone ?? null,
          address_line1: parts[0],
          address_line2: null,
          city: parts[1],
          county: parts.length > 2 ? parts.slice(2).join(', ') : null,
          postcode: normalizePostcode(explicitPostcode),
        }
      }
    } else if (parsed) {
      address = { recipient_name: fullName ?? null, phone: phone ?? null, ...parsed }
    }
  }

  if (Object.keys(contact).length === 0 && !address) return null
  return { contact, address }
}
