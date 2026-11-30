import { describe, it, expect } from 'vitest'
import {
  normalizePostcode,
  addressKey,
  cleanText,
  validateAddressInput,
  chooseDefault,
  promotionAfterDelete,
  sortAddresses,
  formatAddressLines,
  labelFromAddress,
} from './address-book'

describe('normalizePostcode', () => {
  it('upper-cases and inserts the single space UK postcodes always have', () => {
    expect(normalizePostcode('rh29ae')).toBe('RH2 9AE')
    expect(normalizePostcode(' RH29AE ')).toBe('RH2 9AE')
    expect(normalizePostcode('rh2  9ae')).toBe('RH2 9AE')
    expect(normalizePostcode('Sw1a1aa')).toBe('SW1A 1AA')
  })

  it("leaves a value it cannot read as a postcode alone, in upper case", () => {
    // Not a UK postcode shape, so it is not gummed into "NOTAPOSTC ODE"; validation rejects it.
    expect(normalizePostcode('')).toBe('')
    expect(normalizePostcode('NOTAPOSTCODE')).toBe('NOTAPOSTCODE')
    expect(normalizePostcode('not a postcode')).toBe('NOTAPOSTCODE')
  })
})

describe('addressKey', () => {
  it('ignores case, spacing and punctuation so the same house dedupes', () => {
    expect(addressKey('12 Bell Street', 'rh2 9ae')).toBe(addressKey('12 BELL STREET', 'RH2 9AE'))
    expect(addressKey('12 Bell Street', 'rh2 9ae')).toBe(addressKey(' 12  bell street. ', 'RH29AE'))
  })

  it('treats a different house number on the same street as a different address', () => {
    expect(addressKey('12 Bell Street', 'RH2 9AE')).not.toBe(addressKey('14 Bell Street', 'RH2 9AE'))
  })
})

describe('cleanText', () => {
  it('collapses whitespace and returns null for blank input', () => {
    expect(cleanText('  Jane   Smith ')).toBe('Jane Smith')
    expect(cleanText('   ')).toBeNull()
    expect(cleanText(undefined)).toBeNull()
  })
})

describe('validateAddressInput', () => {
  const valid = { address_line1: '12 Bell Street', city: 'Reigate', postcode: 'rh29ae' }

  it('accepts a minimal UK address and normalises what it stores', () => {
    const result = validateAddressInput(valid)
    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.value.postcode).toBe('RH2 9AE')
      expect(result.value.address_line1).toBe('12 Bell Street')
      // Optional fields become null, never empty strings.
      expect(result.value.address_line2).toBeNull()
      expect(result.value.county).toBeNull()
      expect(result.value.recipient_name).toBeNull()
    }
  })

  it('defaults the label to Home', () => {
    const result = validateAddressInput(valid)
    expect(result.ok && result.value.label).toBe('Home')
  })

  it('requires the street, the town and the postcode', () => {
    const cases = [
      { field: 'address_line1' as const, pattern: /first line of the address/i },
      { field: 'city' as const, pattern: /town or city/i },
      { field: 'postcode' as const, pattern: /postcode/i },
    ]
    for (const { field, pattern } of cases) {
      const result = validateAddressInput({ ...valid, [field]: '  ' })
      expect(result.ok).toBe(false)
      if (!result.ok) expect(result.error).toMatch(pattern)
    }
  })

  it('rejects a postcode that is clearly not a UK one', () => {
    const result = validateAddressInput({ ...valid, postcode: 'X' })
    expect(result.ok).toBe(false)
  })

  it('caps runaway text rather than storing it', () => {
    const result = validateAddressInput({ ...valid, address_line1: 'a'.repeat(500) })
    expect(result.ok).toBe(false)
  })
})

describe('chooseDefault', () => {
  it('makes the first saved address the default', () => {
    expect(chooseDefault({ existingCount: 0, requested: false })).toBe(true)
  })

  it('does not silently replace an existing default', () => {
    expect(chooseDefault({ existingCount: 3, requested: false })).toBe(false)
  })

  it('honours an explicit request to be the default', () => {
    expect(chooseDefault({ existingCount: 3, requested: true })).toBe(true)
  })
})

describe('promotionAfterDelete', () => {
  const rows = [
    { id: 'a', is_default: true, updated_at: '2026-11-01T10:00:00Z' },
    { id: 'b', is_default: false, updated_at: '2026-11-03T10:00:00Z' },
    { id: 'c', is_default: false, updated_at: '2026-11-02T10:00:00Z' },
  ]

  it('promotes the most recently updated address when the default is deleted', () => {
    expect(promotionAfterDelete(rows, 'a')).toBe('b')
  })

  it('promotes nothing when a non-default address is deleted', () => {
    expect(promotionAfterDelete(rows, 'c')).toBeNull()
  })

  it('promotes nothing when it was the last address', () => {
    expect(promotionAfterDelete([{ id: 'a', is_default: true, updated_at: '2026-11-01T10:00:00Z' }], 'a')).toBeNull()
  })
})

describe('sortAddresses', () => {
  it('puts the default first, then the most recently updated', () => {
    const rows = [
      { id: 'old', is_default: false, updated_at: '2026-11-01T00:00:00Z' },
      { id: 'default', is_default: true, updated_at: '2026-10-01T00:00:00Z' },
      { id: 'new', is_default: false, updated_at: '2026-11-09T00:00:00Z' },
    ]
    expect(sortAddresses(rows).map((r) => r.id)).toEqual(['default', 'new', 'old'])
  })

  it('does not mutate the array it is given', () => {
    const rows = [
      { id: 'x', is_default: false, updated_at: '2026-11-01T00:00:00Z' },
      { id: 'y', is_default: true, updated_at: '2026-10-01T00:00:00Z' },
    ]
    const copy = [...rows]
    sortAddresses(rows)
    expect(rows).toEqual(copy)
  })
})

describe('formatAddressLines', () => {
  it('joins the parts that exist, in postal order', () => {
    expect(formatAddressLines({
      address_line1: '12 Bell Street',
      address_line2: 'Flat 2',
      city: 'Reigate',
      county: 'Surrey',
      postcode: 'RH2 9AE',
    })).toEqual(['12 Bell Street', 'Flat 2', 'Reigate', 'Surrey', 'RH2 9AE'])
  })

  it('skips the optional parts that are missing', () => {
    expect(formatAddressLines({ address_line1: '12 Bell Street', city: 'Reigate', postcode: 'RH2 9AE' }))
      .toEqual(['12 Bell Street', 'Reigate', 'RH2 9AE'])
  })
})

describe('labelFromAddress', () => {
  it('suggests Home for the first address', () => {
    expect(labelFromAddress({ existingCount: 0 })).toBe('Home')
  })

  it('suggests Work for the second', () => {
    expect(labelFromAddress({ existingCount: 1 })).toBe('Work')
  })

  it('falls back to Other beyond that', () => {
    expect(labelFromAddress({ existingCount: 4 })).toBe('Other')
  })
})
