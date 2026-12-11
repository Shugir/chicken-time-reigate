import { describe, it, expect } from 'vitest'
import { newPasswordProblem, resetRedirectUrl, MIN_PASSWORD_LENGTH } from './password-reset'

describe('newPasswordProblem', () => {
  it('rejects short passwords', () => {
    expect(newPasswordProblem('a'.repeat(MIN_PASSWORD_LENGTH - 1), 'a'.repeat(MIN_PASSWORD_LENGTH - 1))).toMatch(/at least 8/)
  })
  it('rejects a mismatch', () => {
    expect(newPasswordProblem('longenough1', 'longenough2')).toBe('Passwords do not match.')
  })
  it('accepts a matching password of the minimum length', () => {
    expect(newPasswordProblem('12345678', '12345678')).toBeNull()
  })
})

describe('resetRedirectUrl', () => {
  it('points at the reset page on the same origin', () => {
    expect(resetRedirectUrl('https://newchickentime.com')).toBe('https://newchickentime.com/reset-password')
  })
})
