import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createUnsubscribeToken, readUnsubscribeToken } from './unsubscribe-token'

const USER = '11111111-1111-4111-8111-111111111111'
const OTHER = '22222222-2222-4222-8222-222222222222'
const soon = () => new Date(Date.now() + 60_000)
const encode = (text: string) => Buffer.from(text).toString('base64url')

beforeEach(() => {
  vi.stubEnv('UNSUBSCRIBE_SECRET', 'secret-a')
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'service-key')
})
afterEach(() => vi.unstubAllEnvs())

describe('unsubscribe tokens', () => {
  it('names the account it was made for, and is safe in an address', () => {
    const token = createUnsubscribeToken(USER, soon())
    expect(encodeURIComponent(token)).toBe(token)
    expect(readUnsubscribeToken(token)).toEqual({ ok: true, userId: USER })
  })

  it('is the same every time for the same offer, so a retried email is identical', () => {
    const end = new Date('2027-01-31T23:59:59Z')
    expect(createUnsubscribeToken(USER, end)).toBe(createUnsubscribeToken(USER, end))
  })

  it('refuses a token that was changed to another account or a later date', () => {
    const at = Math.floor(soon().getTime() / 1000)
    const [payload, signature] = createUnsubscribeToken(USER, new Date(at * 1000)).split('.')
    expect(payload).toBe(encode(`${USER}.${at}`))
    for (const forged of [`${OTHER}.${at}`, `${USER}.${at + 999_999}`]) {
      expect(readUnsubscribeToken(`${encode(forged)}.${signature}`)).toEqual({ ok: false, reason: 'invalid' })
    }
    const flipped = (signature[0] === 'A' ? 'B' : 'A') + signature.slice(1)
    expect(readUnsubscribeToken(`${payload}.${flipped}`)).toEqual({ ok: false, reason: 'invalid' })
  })

  it('refuses a bare user id, and anything else that is not a token', () => {
    for (const bad of [USER, encode(`${USER}.9999999999`), `${encode(USER)}.`, '', '.', 'a.b.c', undefined, null, 7, ['x'], 'x'.repeat(5000)]) {
      expect(readUnsubscribeToken(bad)).toEqual({ ok: false, reason: 'invalid' })
    }
  })

  it('expires, and says so only when the signature is genuine', () => {
    const token = createUnsubscribeToken(USER, new Date(Date.now() - 1000))
    expect(readUnsubscribeToken(token)).toEqual({ ok: false, reason: 'expired' })
    vi.stubEnv('UNSUBSCRIBE_SECRET', 'secret-b')
    expect(readUnsubscribeToken(token)).toEqual({ ok: false, reason: 'invalid' })
  })

  it('keeps links working when UNSUBSCRIBE_SECRET is added later', () => {
    vi.stubEnv('UNSUBSCRIBE_SECRET', '')
    const token = createUnsubscribeToken(USER, soon())
    vi.stubEnv('UNSUBSCRIBE_SECRET', 'secret-a')
    expect(readUnsubscribeToken(token)).toMatchObject({ ok: true })
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', '')
    expect(readUnsubscribeToken(token)).toMatchObject({ ok: false })
  })

  it('never signs without a secret', () => {
    vi.stubEnv('UNSUBSCRIBE_SECRET', '')
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', '')
    expect(() => createUnsubscribeToken(USER, soon())).toThrow()
  })
})
