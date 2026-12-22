import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { renderToStaticMarkup } from 'react-dom/server'

// The unsubscribe page and API, and the account setting. What the database does with a
// choice is tested for real in supabase/tests/marketing_consent.sql.
const USER = '11111111-1111-4111-8111-111111111111'
let rpcs: [string, unknown][]
let rpcError: object | null
let signedIn: string | null

vi.mock('@/lib/supabase-admin', () => ({
  supabaseAdmin: { rpc: async (fn: string, args: unknown) => { rpcs.push([fn, args]); return { error: rpcError } } },
}))
vi.mock('@/lib/marketing-settings-server', () => ({ getStoreBasics: async () => ({ logo_url: null }) }))
vi.mock('@/lib/account/address-routes', () => ({ signedInUserId: async () => signedIn }))

import * as unsubscribe from '@/app/api/unsubscribe/route'
import UnsubscribePage from '@/app/unsubscribe/page'
import { PUT } from '@/app/api/account/marketing/route'
import { createUnsubscribeToken } from './unsubscribe-token'

const token = (ms = 60_000) => createUnsubscribeToken(USER, new Date(Date.now() + ms))
const post = (path: string, init: ConstructorParameters<typeof NextRequest>[1] = {}) => unsubscribe.POST(new NextRequest(`http://x${path}`, { method: 'POST', ...init }))
const form = (fields: Record<string, string>) => ({ body: new URLSearchParams(fields) })
const OPTED_OUT = [['set_marketing_opt_in', { p_user_id: USER, p_opt_in: false, p_source: 'unsubscribe_link' }]]

beforeEach(() => {
  vi.stubEnv('UNSUBSCRIBE_SECRET', 'secret')
  rpcs = []; rpcError = null; signedIn = null
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('opening the link (mail scanners do this)', () => {
  const page = async (query: Record<string, string>) => renderToStaticMarkup(await UnsubscribePage({ searchParams: Promise.resolve(query) }))

  it('asks first, and changes nothing', async () => {
    const t = token()
    const html = await page({ token: t })
    expect(html).toContain('Unsubscribe from voucher emails</button>')
    expect(html).toContain('method="post"')
    expect(html).toContain(`value="${t}"`)
    expect(rpcs).toEqual([])
  })

  it('has no way to unsubscribe with a GET', () => {
    expect(Object.keys(unsubscribe)).not.toEqual(expect.arrayContaining(['GET']))
    expect(Object.keys(unsubscribe)).not.toEqual(expect.arrayContaining(['HEAD']))
  })

  it('offers no button for a bad or expired link', async () => {
    for (const [query, heading] of [[{ token: 'nope' }, 'does not work'], [{}, 'does not work'], [{ token: token(-1000) }, 'has expired'], [{ status: 'done' }, 'You are unsubscribed']] as const) {
      const html = await page(query)
      expect(html).toContain(heading)
      expect(html).not.toContain('<form')
    }
    expect(rpcs).toEqual([])
  })
})

describe('POST /api/unsubscribe', () => {
  it('answers a one-click request from Gmail or Yahoo without a redirect', async () => {
    const res = await post(`/api/unsubscribe?token=${token()}`, form({ 'List-Unsubscribe': 'One-Click' }))
    expect(res.status).toBe(200)
    expect(rpcs).toEqual(OPTED_OUT)
  })

  it('accepts the one-click body as multipart, or missing altogether', async () => {
    const body = new FormData()
    body.set('List-Unsubscribe', 'One-Click')
    expect((await post(`/api/unsubscribe?token=${token()}`, { body })).status).toBe(200)
    expect((await post(`/api/unsubscribe?token=${token()}`)).status).toBe(200)
    expect(rpcs).toHaveLength(2)
  })

  it('sends the page\'s own form back to a page with no token in its address', async () => {
    const res = await post('/api/unsubscribe', form({ from: 'page', token: token() }))
    expect([res.status, res.headers.get('location')]).toEqual([303, '/unsubscribe?status=done'])
    expect(rpcs).toEqual(OPTED_OUT)
  })

  it('accepts JSON', async () => {
    const res = await post('/api/unsubscribe', { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: token() }) })
    expect([res.status, await res.json()]).toEqual([200, { unsubscribed: true }])
    expect(rpcs).toEqual(OPTED_OUT)
  })

  it('refuses a tampered, expired, missing or unsigned token', async () => {
    const good = token()
    const tampered = good.slice(0, -2) + (good.endsWith('AA') ? 'BB' : 'AA')
    for (const t of [tampered, token(-1000), '', USER]) {
      const res = await post(`/api/unsubscribe?token=${t}`, form({ 'List-Unsubscribe': 'One-Click' }))
      expect(res.status).toBe(400)
    }
    const res = await post('/api/unsubscribe', form({ from: 'page', token: token(-1000) }))
    expect(res.headers.get('location')).toBe('/unsubscribe?status=expired')
    expect(rpcs).toEqual([])
  })

  it('never claims success when it could not be saved', async () => {
    rpcError = { code: 'XX000' }
    const t = token()
    expect((await post(`/api/unsubscribe?token=${t}`)).status).toBe(500)
    expect((await post('/api/unsubscribe', form({ from: 'page', token: t }))).headers.get('location')).toBe(`/unsubscribe?status=error&token=${t}`)
  })
})

describe('PUT /api/account/marketing', () => {
  const put = (body: unknown) => PUT(new NextRequest('http://x/', { method: 'PUT', body: JSON.stringify(body) }))

  it('changes only the signed-in customer, whatever the body says', async () => {
    signedIn = USER
    expect((await put({ optIn: true, userId: 'someone-else', source: 'admin' })).status).toBe(200)
    expect((await put({ optIn: false })).status).toBe(200)
    expect(rpcs.map(([, args]) => args)).toEqual([true, false].map((p_opt_in) => ({ p_user_id: USER, p_opt_in, p_source: 'account' })))
  })

  it('needs a session and a clear choice', async () => {
    expect((await put({ optIn: true })).status).toBe(401)
    signedIn = USER
    for (const body of [{}, { optIn: 'true' }, null]) expect((await put(body)).status).toBe(400)
    expect(rpcs).toEqual([])
  })
})
