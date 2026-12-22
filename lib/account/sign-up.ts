// What sign-up collects and stores.
//
// The metadata written into `auth.signUp({ options: { data } })` is read by the
// `handle_new_user` trigger to create the profile and the customer's first saved address.
// Keeping its shape in one tested function means the form, the trigger and checkout
// autofill cannot drift apart.

import { cleanText, normalizePostcode } from './address-book'

const UK_PHONE_RE = /^(\+44|0044|0)(7\d{9}|[1-9]\d{8,9})$/

/** The same rule the checkout uses, so sign-up cannot accept a number checkout refuses. */
export function isValidUKPhone(value: string): boolean {
  return UK_PHONE_RE.test(value.replace(/[\s\-().]/g, ''))
}

const UK_POSTCODE = /^[A-Z]{1,2}\d[A-Z\d]? \d[A-Z]{2}$/

export interface SignUpInput {
  fullName?: string | null
  phone?: string | null
  addressLine1?: string | null
  addressLine2?: string | null
  city?: string | null
  county?: string | null
  postcode?: string | null
  label?: string | null
}

export interface SignUpDetails {
  full_name: string
  phone: string
  address_line1: string | null
  address_line2: string | null
  city: string | null
  county: string | null
  postcode: string | null
  label: string
}

export type SignUpResult = { ok: true; value: SignUpDetails } | { ok: false; error: string }

/**
 * Validates the details sign-up now asks for. The address is optional: a customer may
 * sign up on a phone and add an address later, and forcing it would make signing up
 * harder than it was. If any part of an address is given, though, it must be usable.
 */
export function validateSignUpDetails(input: SignUpInput): SignUpResult {
  const fullName = cleanText(input.fullName)
  if (!fullName) return { ok: false, error: 'Enter your full name.' }

  const phone = cleanText(input.phone)
  if (!phone) return { ok: false, error: 'Enter a phone number.' }
  if (!isValidUKPhone(phone)) return { ok: false, error: 'Enter a valid UK phone number.' }

  const line1 = cleanText(input.addressLine1)
  const line2 = cleanText(input.addressLine2)
  const city = cleanText(input.city)
  const county = cleanText(input.county)
  const rawPostcode = cleanText(input.postcode)
  const postcode = rawPostcode ? normalizePostcode(rawPostcode) : null

  const anyAddress = Boolean(line1 || city || postcode)
  if (anyAddress) {
    if (!line1) return { ok: false, error: 'Enter the first line of the address.' }
    if (!city) return { ok: false, error: 'Enter the town or city.' }
    if (!postcode) return { ok: false, error: 'Enter the postcode.' }
    if (!UK_POSTCODE.test(postcode)) return { ok: false, error: 'That does not look like a UK postcode.' }
  }

  return {
    ok: true,
    value: {
      full_name: fullName,
      phone,
      address_line1: anyAddress ? line1 : null,
      address_line2: anyAddress ? line2 : null,
      city: anyAddress ? city : null,
      county: anyAddress ? county : null,
      postcode: anyAddress ? postcode : null,
      label: cleanText(input.label)?.slice(0, 40) ?? 'Home',
    },
  }
}

/**
 * The flat metadata keys the trigger reads. Address keys are omitted entirely when there
 * is no address, so the trigger's "is there an address?" test stays simple and a sign-up
 * without one never creates an empty row. The marketing key is likewise only there when
 * the customer ticked the box: its absence means no consent.
 */
export function buildSignUpMetadata(details: SignUpDetails, marketingOptIn = false): Record<string, string> {
  const metadata: Record<string, string> = {
    full_name: details.full_name,
    phone: details.phone,
  }
  if (details.address_line1 && details.city && details.postcode) {
    metadata.address_line1 = details.address_line1
    if (details.address_line2) metadata.address_line2 = details.address_line2
    metadata.city = details.city
    if (details.county) metadata.county = details.county
    metadata.postcode = details.postcode
    metadata.label = details.label
  }
  if (marketingOptIn) metadata.marketing_opt_in = 'true'
  return metadata
}
