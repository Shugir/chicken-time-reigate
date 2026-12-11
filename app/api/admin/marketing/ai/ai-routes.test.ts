import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

type Perms = { email: string; role: 'owner' | 'staff'; permissions: string[]; isOwner: boolean } | null
let perms: Perms = null
let factsLoaded = 0

vi.mock('@/lib/get-user-permissions', async (orig) => ({
  ...(await orig<typeof import('@/lib/get-user-permissions')>()),
  getUserPermissions: async () => perms,
}))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: {} }))
vi.mock('@/lib/ai/marketing-context-server', () => ({
  loadMarketingFacts: async () => {
    factsLoaded += 1
    return {
      name: 'Chicken Time Reigate', summary: null, address: null, phone: null, hours: [],
      serviceAreas: [], cuisines: [], deals: [{ name: 'Family Bucket', price: 19.99 }], menu: [],
    }
  },
  loadFocusDeal: async (id: string) => (id === 'live' ? { name: 'Family Bucket', price: 19.99 } : null),
  loadFocusMenuItem: async () => null,
}))

import { GET as status } from './status/route'
import { POST as socialPost } from './social-post/route'
import { POST as seoDraft } from './seo-draft/route'

const MARKETING: Perms = { email: 'm@x', role: 'staff', permissions: ['Marketing'], isOwner: false }
const post = (body: unknown) => new Request('http://x', { method: 'POST', body: JSON.stringify(body) })
const reply = (content: string) => new Response(JSON.stringify({ choices: [{ message: { content } }] }))
let fetchMock: ReturnType<typeof vi.fn>

beforeEach(() => {
  factsLoaded = 0
  vi.stubEnv('DEEPINFRA_API_KEY', 'secret-key-123')
  fetchMock = vi.fn()
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe('requireMarketing gate on every AI route', () => {
  it('401 signed out, 403 without Marketing; nothing loaded or called', async () => {
    const cases: Array<[Perms, number]> = [[null, 401], [{ email: 's@x', role: 'staff', permissions: ['StoreSettings'], isOwner: false }, 403]]
    for (const [p, code] of cases) {
      perms = p
      expect((await status()).status).toBe(code)
      expect((await socialPost(post({ platform: 'x' }))).status).toBe(code)
      expect((await seoDraft(post({ mode: 'faqs' }))).status).toBe(code)
    }
    expect(factsLoaded).toBe(0)
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe('GET status', () => {
  it('reports configuration and never the key', async () => {
    perms = MARKETING
    const res = await status()
    const text = await res.text()
    expect(res.status).toBe(200)
    expect(JSON.parse(text)).toEqual({ configured: true, model: 'meta-llama/Llama-3.3-70B-Instruct-Turbo' })
    expect(text).not.toContain('secret-key-123')
    vi.stubEnv('DEEPINFRA_API_KEY', '')
    expect((await (await status()).json()).configured).toBe(false)
  })
})

describe('POST social-post', () => {
  beforeEach(() => { perms = MARKETING })

  it('503 calmly when the key is missing, without calling DeepInfra', async () => {
    vi.stubEnv('DEEPINFRA_API_KEY', '')
    const res = await socialPost(post({ platform: 'instagram' }))
    expect(res.status).toBe(503)
    expect(await res.json()).toMatchObject({ configured: false })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('400 on a bad request, 404 for a deal that is not live', async () => {
    expect((await socialPost(post({ platform: 'myspace' }))).status).toBe(400)
    expect((await socialPost(post({ platform: 'x', dealId: 'gone' }))).status).toBe(404)
  })

  it('grounds the prompt in the live deal price and returns the post', async () => {
    fetchMock.mockResolvedValue(reply('```json\n{"headline":"H","caption":"Bucket night","hashtags":["Wings"],"cta":"Order now"}\n```'))
    const res = await socialPost(post({ platform: 'instagram', dealId: 'live', tone: 'family' }))
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ headline: 'H', caption: 'Bucket night', hashtags: ['#Wings'], cta: 'Order now' })
    const prompt = JSON.parse(fetchMock.mock.calls[0][1].body).messages[1].content
    expect(prompt).toContain('FEATURE THIS ITEM:\n- Family Bucket: £19.99')
  })

  it('502 when the reply has no caption', async () => {
    fetchMock.mockResolvedValue(reply('{"headline":"H"}'))
    expect((await socialPost(post({ platform: 'x' }))).status).toBe(502)
  })
})

describe('POST seo-draft', () => {
  beforeEach(() => { perms = MARKETING })

  it('returns a draft for review', async () => {
    fetchMock.mockResolvedValue(reply('{"business_summary":"Fried chicken in Reigate."}'))
    const res = await seoDraft(post({ mode: 'geo_summary' }))
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ mode: 'geo_summary', business_summary: 'Fried chicken in Reigate.' })
  })

  it('400 for an unknown mode, 503 without a key', async () => {
    expect((await seoDraft(post({ mode: 'publish' }))).status).toBe(400)
    vi.stubEnv('DEEPINFRA_API_KEY', '')
    expect((await seoDraft(post({ mode: 'faqs' }))).status).toBe(503)
  })
})
