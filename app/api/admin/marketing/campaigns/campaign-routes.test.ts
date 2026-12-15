import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

type Perms = { email: string; role: 'owner' | 'staff'; permissions: string[]; isOwner: boolean } | null
let perms: Perms = null

const ID = '11111111-2222-4333-8444-555555555555'
const DEAL = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee'
const touched: string[] = []
const uploads: Array<{ bucket: string; path: string; bytes: Uint8Array; opts: Record<string, unknown> }> = []
let factsLoaded = 0

const baseRow = {
  id: ID, slug: 'friday-wings-x9a2', name: 'Friday wings', target_path: '/', deal_id: null, menu_item_id: null,
  platform: 'multi', utm_campaign: 'friday-wings', og_title: 'T', og_description: 'D', image_url: null,
  generated_copy: {}, created_at: '2026-12-15T00:00:00Z', updated_at: '2026-12-15T00:00:00Z',
}

/** Minimal chainable stand-in for the service-role client; records every table touched. */
function from(table: string) {
  touched.push(table)
  let op = 'select'
  let payload: Record<string, unknown> = {}
  const filters: Record<string, unknown> = {}
  const q: Record<string, unknown> = {}
  q.select = () => q
  q.order = () => q
  q.limit = async () => ({ data: [baseRow], error: null })
  q.insert = (p: Record<string, unknown>) => { op = 'insert'; payload = p; return q }
  q.update = (p: Record<string, unknown>) => { op = 'update'; payload = p; return q }
  q.delete = () => { op = 'delete'; return q }
  q.eq = (k: string, v: unknown) => { filters[k] = v; return q }
  q.single = async () => ({ data: { ...baseRow, ...payload }, error: null })
  q.maybeSingle = async () => ({ data: op === 'update' && filters.id === ID ? { ...baseRow, ...payload } : null, error: null })
  q.then = (resolve: (v: unknown) => unknown) =>
    Promise.resolve({ data: op === 'delete' && filters.id === ID ? [{ id: ID }] : [], error: null }).then(resolve)
  return q
}

vi.mock('@/lib/get-user-permissions', async (orig) => ({
  ...(await orig<typeof import('@/lib/get-user-permissions')>()),
  getUserPermissions: async () => perms,
}))
vi.mock('@/lib/supabase-admin', () => ({
  supabaseAdmin: {
    from: (t: string) => from(t),
    storage: {
      from: (bucket: string) => ({
        upload: async (path: string, bytes: Uint8Array, opts: Record<string, unknown>) => {
          uploads.push({ bucket, path, bytes, opts })
          return { data: { path }, error: null }
        },
        getPublicUrl: (path: string) => ({ data: { publicUrl: `https://sb.test/storage/v1/object/public/${bucket}/${path}` } }),
      }),
    },
  },
}))
vi.mock('@/lib/ai/marketing-context-server', () => ({
  loadMarketingFacts: async () => {
    factsLoaded += 1
    return {
      name: 'Chicken Time Reigate', summary: null, address: null, phone: null,
      hours: [{ label: 'Mon–Sun', time: '12:00–23:00' }], serviceAreas: ['Reigate', 'Redhill'], cuisines: [],
      deals: [{ name: 'Family Bucket', price: 21.99 }], menu: [],
    }
  },
  loadFocusDeal: async (id: string) => (id === DEAL ? { name: 'Family Bucket', price: 21.99 } : null),
  loadFocusMenuItem: async () => null,
}))

import { GET as list, POST as create } from './route'
import { PATCH as patch, DELETE as remove } from './[id]/route'
import { POST as uploadImage } from './upload-image/route'
import { POST as campaignPack } from '../ai/campaign-pack/route'
import { POST as generateImage } from '../ai/generate-image/route'
import { DEEPINFRA_IMAGE_URL } from '@/lib/ai/deepinfra'

const MARKETING: Perms = { email: 'm@x', role: 'staff', permissions: ['Marketing'], isOwner: false }
const json = (body: unknown, method = 'POST') => new Request('http://x', { method, body: JSON.stringify(body) })
const ctx = (id: string) => ({ params: Promise.resolve({ id }) })
const fileForm = (type: string, size: number) => {
  const fd = new FormData()
  fd.append('file', new File([new Uint8Array(size)], 'photo', { type }))
  return new Request('http://x', { method: 'POST', body: fd })
}
const validCampaign = {
  name: 'Friday wings', target_path: `/deals/${DEAL}`, platform: 'instagram',
  og_title: 'Friday wings for £5.99', og_description: 'Crispy wings in Reigate.', image_url: null, generated_copy: {},
}
const PNG_B64 = Buffer.from('fake-png-bytes').toString('base64')

let fetchMock: ReturnType<typeof vi.fn>
beforeEach(() => {
  touched.length = 0
  uploads.length = 0
  factsLoaded = 0
  vi.stubEnv('DEEPINFRA_API_KEY', 'secret-key-123')
  vi.stubEnv('DEEPINFRA_MODEL', '')
  vi.stubEnv('DEEPINFRA_IMAGE_MODEL', '')
  fetchMock = vi.fn()
  vi.stubGlobal('fetch', fetchMock)
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const calls = () => [
  list(),
  create(json(validCampaign)),
  patch(json({ name: 'x' }, 'PATCH'), ctx(ID)),
  remove(new Request('http://x', { method: 'DELETE' }), ctx(ID)),
  uploadImage(fileForm('image/png', 10)),
  campaignPack(json({ targetType: 'home', platforms: ['x'] })),
  generateImage(json({ prompt: 'wings', aspectRatio: 'og' })),
]

describe('requireMarketing on every campaign route', () => {
  it('401 signed out and 403 without Marketing; nothing read, stored or called', async () => {
    for (const [p, code] of [[null, 401], [{ email: 's@x', role: 'staff', permissions: ['StoreSettings'], isOwner: false }, 403]] as const) {
      perms = p as Perms
      for (const res of await Promise.all(calls())) expect(res.status).toBe(code)
    }
    expect(touched).toEqual([])
    expect(uploads).toEqual([])
    expect(factsLoaded).toBe(0)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('passes Marketing staff and owners', async () => {
    fetchMock.mockImplementation(async (url: string) => url === DEEPINFRA_IMAGE_URL
      ? new Response(JSON.stringify({ data: [{ b64_json: PNG_B64 }] }))
      : new Response(JSON.stringify({ choices: [{ message: { content: '{"ogTitle":"Hot wings","posts":{"x":{"caption":"Wings!"}}}' } }] })))
    for (const p of [MARKETING, { email: 'o@x', role: 'owner', permissions: [], isOwner: true }] as Perms[]) {
      perms = p
      const statuses = (await Promise.all(calls())).map((r) => r.status)
      expect(statuses).toEqual([200, 201, 200, 200, 201, 200, 200])
    }
  })
})

describe('campaign CRUD', () => {
  beforeEach(() => { perms = MARKETING })

  it('lists newest first', async () => {
    const body = await (await list()).json()
    expect(body.campaigns[0]).toMatchObject({ id: ID, slug: 'friday-wings-x9a2' })
  })

  it('creates with a unique URL-safe slug and ties a deal target to its deal', async () => {
    const res = await create(json(validCampaign))
    const { campaign } = await res.json()
    expect(res.status).toBe(201)
    expect(campaign.slug).toMatch(/^friday-wings-[a-z0-9]{4}$/)
    expect(campaign.deal_id).toBe(DEAL)
    expect(campaign.utm_campaign).toBe('friday-wings')
  })

  it.each([
    'https://evil.example', '//evil.example', '/admin', '/deals/not-a-uuid', '/deals/../admin', `/deals/${DEAL}?x=1`,
  ])('rejects target %s with 400 and writes nothing', async (target_path) => {
    const res = await create(json({ ...validCampaign, target_path }))
    expect(res.status).toBe(400)
    expect(touched).toEqual([])
  })

  it('rejects a non-https image and an unknown platform', async () => {
    expect((await create(json({ ...validCampaign, image_url: 'http://x.test/a.png' }))).status).toBe(400)
    expect((await create(json({ ...validCampaign, platform: 'myspace' }))).status).toBe(400)
  })

  it('PATCH and DELETE answer 404 for an unknown or malformed id', async () => {
    expect((await patch(json({ name: 'x' }, 'PATCH'), ctx(DEAL))).status).toBe(404)
    expect((await patch(json({ name: 'x' }, 'PATCH'), ctx('nope'))).status).toBe(404)
    expect((await remove(new Request('http://x', { method: 'DELETE' }), ctx('nope'))).status).toBe(404)
    expect((await patch(json({}, 'PATCH'), ctx(ID))).status).toBe(400)
  })
})

describe('upload-image', () => {
  beforeEach(() => { perms = MARKETING })

  it('rejects the wrong type and oversize files', async () => {
    expect((await uploadImage(fileForm('image/gif', 10))).status).toBe(415)
    expect((await uploadImage(fileForm('image/svg+xml', 10))).status).toBe(415)
    expect((await uploadImage(fileForm('image/png', 5 * 1024 * 1024 + 1))).status).toBe(413)
    expect(uploads).toEqual([])
  })

  it('stores each upload under a new public URL', async () => {
    const a = await (await uploadImage(fileForm('image/jpeg', 10))).json()
    const b = await (await uploadImage(fileForm('image/jpeg', 10))).json()
    expect(a.imageUrl).toMatch(/^https:\/\/sb\.test\/storage\/v1\/object\/public\/brand\/marketing-campaigns\/\d+-[0-9a-f-]{36}\.jpg$/)
    expect(a.imageUrl).not.toBe(b.imageUrl)
    expect(uploads[0].opts).toMatchObject({ upsert: false, contentType: 'image/jpeg' })
  })
})

describe('generate-image', () => {
  beforeEach(() => { perms = MARKETING })

  it('generates with FLUX, decodes b64_json and uploads it as a png', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ data: [{ b64_json: PNG_B64 }] })))
    const res = await generateImage(json({ prompt: 'Crispy wings', aspectRatio: 'story' }))
    expect(res.status).toBe(200)
    const { imageUrl } = await res.json()
    expect(imageUrl).toMatch(/\/brand\/marketing-campaigns\/\d+-[0-9a-f-]{36}\.png$/)
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe(DEEPINFRA_IMAGE_URL)
    expect(init.headers.Authorization).toBe('Bearer secret-key-123')
    expect(JSON.parse(init.body)).toMatchObject({ model: 'black-forest-labs/FLUX-1-schnell', size: '768x1344', prompt: 'Crispy wings' })
    expect(Buffer.from(uploads[0].bytes).toString()).toBe('fake-png-bytes')
    expect(uploads[0].opts.contentType).toBe('image/png')
  })

  it('refuses models off the allow-list and bad shapes before calling DeepInfra', async () => {
    expect((await generateImage(json({ prompt: 'x', imageModel: 'stability/sdxl' }))).status).toBe(400)
    expect((await generateImage(json({ prompt: 'x', aspectRatio: 'banner' }))).status).toBe(400)
    expect((await generateImage(json({ prompt: '' }))).status).toBe(400)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('503 without a key, 502 when DeepInfra fails; nothing uploaded', async () => {
    vi.stubEnv('DEEPINFRA_API_KEY', '')
    expect((await generateImage(json({ prompt: 'x' }))).status).toBe(503)
    vi.stubEnv('DEEPINFRA_API_KEY', 'k')
    fetchMock.mockResolvedValue(new Response('{}', { status: 500 }))
    expect((await generateImage(json({ prompt: 'x' }))).status).toBe(502)
    expect(uploads).toEqual([])
  })
})

describe('campaign-pack', () => {
  beforeEach(() => { perms = MARKETING })

  it('grounds the prompt in the live deal price, hours and areas, with the chosen model', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({
      campaignName: 'Family Bucket Friday', ogTitle: 'T'.repeat(80), ogDescription: 'D'.repeat(200),
      imagePrompt: 'Bucket of chicken with a sign saying "ONLY £5"',
      posts: { facebook: { headline: 'H', caption: 'Bucket night', hashtags: ['Bucket'], cta: 'Order' }, x: { caption: 'Hi' } },
    }) } }] })))
    const res = await campaignPack(json({ targetType: 'deal', dealId: DEAL, platforms: ['facebook', 'x'], tone: 'bold', textModel: 'Qwen/Qwen2.5-72B-Instruct' }))
    expect(res.status).toBe(200)
    const pack = await res.json()
    expect(pack.utmCampaign).toBe('family-bucket-friday')
    expect(pack.ogTitle.length).toBeLessThanOrEqual(60)
    expect(pack.ogDescription.length).toBeLessThanOrEqual(155)
    expect(pack.imagePrompt).not.toContain('ONLY £5')
    expect(pack.imagePrompt).toMatch(/No text/)
    expect(Object.keys(pack.posts)).toEqual(['facebook', 'x'])
    const body = JSON.parse(fetchMock.mock.calls[0][1].body)
    expect(body.model).toBe('Qwen/Qwen2.5-72B-Instruct')
    const prompt = body.messages[1].content
    expect(prompt).toContain('Family Bucket: £21.99')
    expect(prompt).toContain('Opening hours: Mon–Sun 12:00–23:00')
    expect(prompt).toContain('Delivery areas: Reigate, Redhill')
    expect(body.messages[0].content).toMatch(/Never claim halal/)
  })

  it('400 for a text model off the allow-list, 404 for a deal that is not live, 503 without a key', async () => {
    expect((await campaignPack(json({ targetType: 'home', platforms: ['x'], textModel: 'openai/gpt-4o' }))).status).toBe(400)
    expect((await campaignPack(json({ targetType: 'deal', dealId: ID, platforms: ['x'] }))).status).toBe(404)
    vi.stubEnv('DEEPINFRA_API_KEY', '')
    expect((await campaignPack(json({ targetType: 'home', platforms: ['x'] }))).status).toBe(503)
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
