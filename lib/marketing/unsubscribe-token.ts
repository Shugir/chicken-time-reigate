// The signed link that lets a customer stop marketing email without signing in. It names one
// account and an end date, and can do nothing but unsubscribe that account.

import { createHmac, timingSafeEqual } from 'node:crypto'

/**
 * UNSUBSCRIBE_SECRET when it is set, otherwise the service key every server already has.
 * Links are accepted under either, so setting the secret later breaks none already sent.
 */
const secrets = () => [process.env.UNSUBSCRIBE_SECRET, process.env.SUPABASE_SERVICE_ROLE_KEY].filter((s): s is string => !!s)

// The prefix keeps these signatures from meaning anything anywhere else the key is used.
const sign = (payload: string, secret: string) => createHmac('sha256', secret).update(`marketing-unsubscribe.v1.${payload}`).digest()

export function createUnsubscribeToken(userId: string, expiresAt: Date): string {
  const [secret] = secrets()
  if (!secret) throw new Error('No secret to sign unsubscribe links with')
  const payload = Buffer.from(`${userId}.${Math.floor(expiresAt.getTime() / 1000)}`).toString('base64url')
  return `${payload}.${sign(payload, secret).toString('base64url')}`
}

export type UnsubscribeToken = { ok: true; userId: string } | { ok: false; reason: 'invalid' | 'expired' }

export function readUnsubscribeToken(token: unknown, now = Date.now()): UnsubscribeToken {
  const [, payload, signature] = (typeof token === 'string' && /^([\w-]{1,200})\.([\w-]{43})$/.exec(token)) || []
  if (!payload) return { ok: false, reason: 'invalid' }
  const given = Buffer.from(signature, 'base64url')
  if (!secrets().some((secret) => timingSafeEqual(given, sign(payload, secret)))) return { ok: false, reason: 'invalid' }
  const [userId, expires] = Buffer.from(payload, 'base64url').toString().split('.')
  return Number(expires) * 1000 > now ? { ok: true, userId } : { ok: false, reason: 'expired' }
}
