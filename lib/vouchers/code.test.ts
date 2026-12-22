import { describe, expect, it } from 'vitest'
import { formatVoucherCode, generateVoucherCode, luhnCheckDigit, parseVoucherCode } from './code'

describe('voucher codes', () => {
  it('computes the published Luhn example (7992739871 -> 3)', () => {
    expect(luhnCheckDigit('7992739871')).toBe('3')
  })

  it('generates distinct 12-digit codes that validate', () => {
    const codes = Array.from({ length: 2000 }, generateVoucherCode)
    expect(codes.every((c) => /^\d{12}$/.test(c) && parseVoucherCode(c) === c)).toBe(true)
    expect(new Set(codes).size).toBe(codes.length)
  })

  it('rejects every single-digit typo', () => {
    const code = generateVoucherCode()
    for (let i = 0; i < 12; i++) {
      for (let d = 0; d < 10; d++) {
        if (String(d) === code[i]) continue
        expect(parseVoucherCode(code.slice(0, i) + d + code.slice(i + 1))).toBeNull()
      }
    }
  })

  it('accepts hyphens and spaces, refuses anything else', () => {
    const code = generateVoucherCode()
    expect(parseVoucherCode(formatVoucherCode(code))).toBe(code)
    expect(parseVoucherCode(` ${code.slice(0, 4)} ${code.slice(4)} `)).toBe(code)
    for (const bad of [null, undefined, '', 'WELCOME10', code.slice(1), `${code}0`]) {
      expect(parseVoucherCode(bad)).toBeNull()
    }
  })

  it('masks partial input', () => {
    expect(formatVoucherCode('')).toBe('')
    expect(formatVoucherCode('48291')).toBe('4829-1')
    expect(formatVoucherCode('482910537741')).toBe('4829-1053-7741')
  })
})
