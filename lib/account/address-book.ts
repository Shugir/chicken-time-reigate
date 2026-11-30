// Address-book rules, pure and shared by the API routes and the two screens that show
// addresses. Kept out of the routes so every rule — postcode normalisation, dedupe,
// default switching, promotion on delete — is testable without a database.

export interface AddressInput {
  label?: string | null
  recipient_name?: string | null
  phone?: string | null
  address_line1?: string | null
  address_line2?: string | null
  city?: string | null
  county?: string | null
  postcode?: string | null
  delivery_notes?: string | null
  is_default?: boolean
}

export interface NormalizedAddress {
  label: string
  recipient_name: string | null
  phone: string | null
  address_line1: string
  address_line2: string | null
  city: string
  county: string | null
  postcode: string
  delivery_notes: string | null
  is_default: boolean
}

export type ValidationResult =
  | { ok: true; value: NormalizedAddress }
  | { ok: false; error: string }

const MAX_LINE = 120
const MAX_NOTES = 300

/** Trim, collapse internal whitespace, and treat blank as absent. */
export function cleanText(value: string | null | undefined): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.replace(/\s+/g, ' ').trim()
  return trimmed.length > 0 ? trimmed : null
}

/**
 * UK postcodes are written as one outward block, a space, then the inward block:
 * "RH2 9AE". Customers type them in every other way, so normalise to that shape.
 * Anything not recognisably a UK postcode is only upper-cased and de-spaced; the
 * validation below is what rejects it.
 */
export function normalizePostcode(value: string | null | undefined): string {
  const compact = String(value ?? '').replace(/\s+/g, '').toUpperCase()
  // Only a shape that is actually a UK postcode gets the space put in, so free text is
  // never gummed into nonsense like "NOTAPOSTC ODE".
  if (!POSTCODE_COMPACT.test(compact)) return compact
  // Inward code is always the last three characters.
  return `${compact.slice(0, -3)} ${compact.slice(-3)}`
}

/** The same rule as UK_POSTCODE below, for a postcode with its space removed. */
const POSTCODE_COMPACT = /^[A-Z]{1,2}\d[A-Z\d]?\d[A-Z]{2}$/
const UK_POSTCODE = /^[A-Z]{1,2}\d[A-Z\d]? \d[A-Z]{2}$/

/**
 * A stable identity for "this same delivery address": the street and the postcode,
 * ignoring case, punctuation and spacing. Two spellings of the same house collapse to
 * one row instead of piling up duplicate addresses.
 */
export function addressKey(line1: string | null | undefined, postcode: string | null | undefined): string {
  const normalise = (s: string | null | undefined) =>
    String(s ?? '').toLowerCase().replace(/[^a-z0-9]/g, '')
  return `${normalise(line1)}|${normalise(normalizePostcode(postcode))}`
}

export function validateAddressInput(input: AddressInput): ValidationResult {
  const line1 = cleanText(input.address_line1)
  const city = cleanText(input.city)
  const postcode = normalizePostcode(input.postcode)

  if (!line1) return { ok: false, error: 'Enter the first line of the address.' }
  if (line1.length > MAX_LINE) return { ok: false, error: 'The first address line is too long.' }
  if (!city) return { ok: false, error: 'Enter the town or city.' }
  if (city.length > MAX_LINE) return { ok: false, error: 'The town or city is too long.' }
  if (!postcode) return { ok: false, error: 'Enter the postcode.' }
  if (!UK_POSTCODE.test(postcode)) return { ok: false, error: 'That does not look like a UK postcode.' }

  const line2 = cleanText(input.address_line2)
  const county = cleanText(input.county)
  const notes = cleanText(input.delivery_notes)
  if (notes && notes.length > MAX_NOTES) return { ok: false, error: 'The delivery note is too long.' }

  return {
    ok: true,
    value: {
      label: cleanText(input.label)?.slice(0, 40) ?? 'Home',
      recipient_name: cleanText(input.recipient_name),
      phone: cleanText(input.phone),
      address_line1: line1,
      address_line2: line2,
      city,
      county,
      postcode,
      delivery_notes: notes,
      is_default: Boolean(input.is_default),
    },
  }
}

/** The first saved address is the default; later ones only if asked to be. */
export function chooseDefault(input: { existingCount: number; requested: boolean }): boolean {
  return input.requested || input.existingCount === 0
}

/**
 * Which address should become default once `deletedId` is removed: the most recently
 * updated survivor, but only when the deleted row was itself the default.
 */
export function promotionAfterDelete(
  rows: { id: string; is_default: boolean; updated_at: string }[],
  deletedId: string,
): string | null {
  const deleted = rows.find((r) => r.id === deletedId)
  if (!deleted?.is_default) return null
  const survivors = rows.filter((r) => r.id !== deletedId)
  if (survivors.length === 0) return null
  return [...survivors].sort((a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at))[0].id
}

/** Default first, then most recently updated. Does not mutate the input. */
export function sortAddresses<T extends { is_default: boolean; updated_at: string }>(rows: T[]): T[] {
  return [...rows].sort((a, b) => {
    if (a.is_default !== b.is_default) return a.is_default ? -1 : 1
    return Date.parse(b.updated_at) - Date.parse(a.updated_at)
  })
}

/** The address as it is written on an envelope: only the parts that exist. */
export function formatAddressLines(address: {
  address_line1: string
  address_line2?: string | null
  city: string
  county?: string | null
  postcode: string
}): string[] {
  return [address.address_line1, address.address_line2, address.city, address.county, address.postcode]
    .filter((part): part is string => Boolean(part && part.trim()))
}

/** A sensible label for a new address: Home, then Work, then Other. */
export function labelFromAddress(input: { existingCount: number }): string {
  if (input.existingCount === 0) return 'Home'
  if (input.existingCount === 1) return 'Work'
  return 'Other'
}
