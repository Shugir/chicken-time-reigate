// The two fingerprints behind "first order only". Stored on each redemption so a second
// account with the same phone or household is recognised.

import { isValidUKPhone } from '@/lib/account/sign-up'
import { normalizePostcode } from '@/lib/account/address-book'

/** Any accepted spelling of a UK number as +44…, or null when it is not one. */
export function voucherPhoneKey(phone: string | null | undefined): string | null {
  const compact = String(phone ?? '').replace(/[\s\-().]/g, '')
  if (!isValidUKPhone(compact)) return null
  return `+44${compact.replace(/^(\+44|0044|0)/, '')}`
}

/**
 * Postcode plus every number in the first address line, so "7 Mill Rd" and
 * "7 Mill Road" match while "Flat 2, 9 Mill Rd" and "Flat 2, 11 Mill Rd" do not.
 * A named house falls back to its letters.
 */
export function voucherAddressKey(line1: string | null | undefined, postcode: string | null | undefined): string | null {
  const code = normalizePostcode(postcode)
  const line = String(line1 ?? '').toUpperCase()
  const house = line.match(/\d+[A-Z]?\b/g)?.join('-') ?? line.replace(/[^A-Z]/g, '')
  return code && house ? `${code}|${house}` : null
}
