import { describe, it, expect } from 'vitest'
import { greetingName } from './page-helpers'
describe('greetingName', () => {
  it('prefers the saved profile name', () => {
    expect(greetingName('Sam Carter', 'sam.carter@example.com')).toBe('Sam')
  })

  it('falls back to a name-shaped email local part', () => {
    expect(greetingName(null, 'sam@example.com')).toBe('sam')
  })

  it('refuses an address that is clearly not a name', () => {
    expect(greetingName(null, 'e2e-account-hub@example.invalid')).toBeNull()
    expect(greetingName(null, 'user1234@example.com')).toBeNull()
    expect(greetingName(null, 'a.b.c@example.com')).toBeNull()
  })

  it('returns null with nothing to go on', () => {
    expect(greetingName(null, null)).toBeNull()
    expect(greetingName('   ', '')).toBeNull()
  })
})
