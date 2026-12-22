import { describe, expect, it } from 'vitest'
import { voucherAddressKey, voucherPhoneKey } from './identity'

describe('first-order fingerprints', () => {
  it('collapses every spelling of one phone number', () => {
    const spellings = ['07700 900123', '+44 7700 900123', '0044 7700-900-123', '(07700) 900123']
    expect(new Set(spellings.map(voucherPhoneKey))).toEqual(new Set(['+447700900123']))
  })

  it('gives no phone key for something that is not a UK number', () => {
    for (const bad of [null, '', '12345', 'call me']) expect(voucherPhoneKey(bad)).toBeNull()
  })

  it('matches one household however the street is written', () => {
    expect(voucherAddressKey('12 High St', 'rh29ae')).toBe(voucherAddressKey('12 High Street', 'RH2 9AE'))
  })

  it('keeps neighbours, flats and named houses apart', () => {
    const keys = [
      voucherAddressKey('12 High St', 'RH2 9AE'),
      voucherAddressKey('12A High St', 'RH2 9AE'),
      voucherAddressKey('Flat 2, 14 High St', 'RH2 9AE'),
      voucherAddressKey('Flat 2, 16 High St', 'RH2 9AE'),
      voucherAddressKey('Rose Cottage', 'RH2 9AE'),
      voucherAddressKey('12 High St', 'RH2 9AF'),
    ]
    expect(new Set(keys).size).toBe(keys.length)
  })

  it('reads the compound address checkout sends', () => {
    expect(voucherAddressKey('Flat 2, 9 Mill Rd, Reigate, RH2 9AE', 'RH2 9AE')).toBe('RH2 9AE|2-9')
    expect(voucherAddressKey('9 Mill Rd, Reigate, Surrey, RH29AE', 'rh2 9ae')).toBe(voucherAddressKey('9 Mill Road', 'RH2 9AE'))
    expect(voucherAddressKey('Rose Cottage, Reigate, RH2 9AE', 'RH2 9AE')).toBe(voucherAddressKey('Rose Cottage', 'RH2 9AE'))
  })

  it('gives no address key when either half is missing', () => {
    expect(voucherAddressKey('12 High St', '')).toBeNull()
    expect(voucherAddressKey(null, 'RH2 9AE')).toBeNull()
  })
})
