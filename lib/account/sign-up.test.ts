import { describe, it, expect } from 'vitest'
import { buildSignUpMetadata, validateSignUpDetails, isValidUKPhone } from './sign-up'

/**
 * What sign-up collects and how it is stored. The metadata is what the database trigger
 * reads to create the profile and the first address, so its shape is a contract: a typo
 * here means a new customer arrives at checkout with empty fields.
 */

const valid = {
  fullName: 'Jane Smith',
  phone: '07700 900000',
  addressLine1: '12 Bell Street',
  city: 'Reigate',
  county: 'Surrey',
  postcode: 'rh29ae',
}

describe('isValidUKPhone', () => {
  it('accepts the common UK mobile and landline forms', () => {
    for (const phone of ['07700 900000', '07700900000', '+447700900000', '01737 000000', '0044 7700 900000']) {
      expect(isValidUKPhone(phone), phone).toBe(true)
    }
  })

  it('rejects something that is clearly not a UK number', () => {
    for (const phone of ['', '123', 'hello', '0770', '12345678901234567']) {
      expect(isValidUKPhone(phone), phone).toBe(false)
    }
  })
})

describe('validateSignUpDetails', () => {
  it('accepts a complete set and normalises the postcode', () => {
    const result = validateSignUpDetails(valid)
    expect(result.ok).toBe(true)
    if (result.ok) expect(result.value.postcode).toBe('RH2 9AE')
  })

  it('requires the full name', () => {
    const result = validateSignUpDetails({ ...valid, fullName: '  ' })
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error).toMatch(/name/i)
  })

  it('requires a phone number the shop could actually ring', () => {
    const result = validateSignUpDetails({ ...valid, phone: '123' })
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error).toMatch(/phone/i)
  })

  it('treats the address as optional: no postcode and no street is a valid sign-up', () => {
    const result = validateSignUpDetails({ fullName: 'Jane Smith', phone: '07700 900000' })
    expect(result.ok).toBe(true)
    if (result.ok) expect(result.value.postcode).toBeNull()
  })

  it('rejects a half-typed address rather than storing something unusable', () => {
    const result = validateSignUpDetails({ ...valid, city: '' })
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error).toMatch(/town|city/i)
  })

  it('rejects a postcode that is not a UK one', () => {
    const result = validateSignUpDetails({ ...valid, postcode: 'zz' })
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error).toMatch(/postcode/i)
  })
})

describe('buildSignUpMetadata', () => {
  it('writes flat keys the trigger can read, with the normalised postcode', () => {
    const result = validateSignUpDetails(valid)
    if (!result.ok) throw new Error('fixture invalid')
    expect(buildSignUpMetadata(result.value)).toEqual({
      full_name: 'Jane Smith',
      phone: '07700 900000',
      address_line1: '12 Bell Street',
      city: 'Reigate',
      county: 'Surrey',
      postcode: 'RH2 9AE',
      label: 'Home',
    })
  })

  it('omits every address key when no address was given, so the trigger skips it', () => {
    const result = validateSignUpDetails({ fullName: 'Jane Smith', phone: '07700 900000' })
    if (!result.ok) throw new Error('fixture invalid')
    expect(buildSignUpMetadata(result.value)).toEqual({ full_name: 'Jane Smith', phone: '07700 900000' })
  })

  it('records marketing consent only when the box was ticked', () => {
    const result = validateSignUpDetails(valid)
    if (!result.ok) throw new Error('fixture invalid')
    expect(buildSignUpMetadata(result.value)).not.toHaveProperty('marketing_opt_in')
    expect(buildSignUpMetadata(result.value, false)).not.toHaveProperty('marketing_opt_in')
    expect(buildSignUpMetadata(result.value, true).marketing_opt_in).toBe('true')
  })

  it('keeps the label the customer chose', () => {
    const result = validateSignUpDetails({ ...valid, label: 'Work' })
    if (!result.ok) throw new Error('fixture invalid')
    expect(buildSignUpMetadata(result.value).label).toBe('Work')
  })
})
