import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { FeedSource } from './merchant-feed'

const load = vi.hoisted(() => vi.fn())
vi.mock('./merchant-feed-server', () => ({ loadMenuSources: load }))

import { buildFoodMenus } from './google-food-menu'
import { syncGoogleMenu } from './google-food-menu-server'
import { GET } from '@/app/api/cron/google-menu/route'
import { NextRequest } from 'next/server'

const item = (over: Partial<FeedSource>): FeedSource => ({
  kind: 'item', id: '1', name: 'Fries', description: null, price: 2.5, image: null, available: true, category: 'Sides', ...over,
})

describe('buildFoodMenus', () => {
  it('follows category order and prices in whole pounds plus nanos', () => {
    const menu = buildFoodMenus(
      [item({}), item({ name: 'Mega  Burger', description: 'Hash <b>brown</b>', price: 6.99, category: 'Burgers' })],
      ['Burgers', 'Sides', 'Empty'], 'https://x.test/',
    )!.menus[0]
    expect(menu.sourceUrl).toBe('https://x.test/order')
    expect(menu.sections.map((s) => s.labels[0].displayName)).toEqual(['Burgers', 'Sides'])
    expect(menu.sections[0].items[0]).toEqual({
      labels: [{ displayName: 'Mega Burger', description: 'Hash brown', languageCode: 'en' }],
      attributes: { price: { currencyCode: 'GBP', units: '6', nanos: 990_000_000 } },
    })
    expect(menu.sections[1].items[0].attributes.price).toEqual({ currencyCode: 'GBP', units: '2', nanos: 500_000_000 })
  })

  it('leaves out sold-out, unpriced and hidden-category items, and never builds an empty menu', () => {
    const out = [item({ available: false }), item({ price: 0 }), item({ price: null }), item({ category: 'Hidden' })]
    expect(buildFoodMenus(out, ['Sides'], 'https://x.test')).toBeNull()
  })

  it('drops a description that only repeats the name', () => {
    const menu = buildFoodMenus([item({ description: 'Fries.' })], ['Sides'], 'https://x.test')!
    expect(menu.menus[0].sections[0].items[0].labels[0]).not.toHaveProperty('description')
  })
})

describe('syncGoogleMenu', () => {
  const fetchMock = vi.fn()
  beforeEach(() => {
    vi.stubGlobal('fetch', fetchMock)
    vi.stubEnv('GOOGLE_BUSINESS_CLIENT_ID', 'id')
    vi.stubEnv('GOOGLE_BUSINESS_CLIENT_SECRET', 'secret')
    vi.stubEnv('GOOGLE_BUSINESS_REFRESH_TOKEN', 'refresh')
    vi.stubEnv('GOOGLE_BUSINESS_LOCATION', 'accounts/1/locations/2')
    load.mockResolvedValue({ items: [item({})], categoryNames: ['Sides'] })
  })
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.resetAllMocks() })

  it('does nothing until every key is set', async () => {
    vi.stubEnv('GOOGLE_BUSINESS_LOCATION', '')
    expect(await syncGoogleMenu()).toEqual({ status: 'off' })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('signs in, then replaces the menu', async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ access_token: 'tok' })).mockResolvedValueOnce(Response.json({}))
    expect(await syncGoogleMenu()).toEqual({ status: 'synced', items: 1 })
    const [url, init] = fetchMock.mock.calls[1]
    expect(url).toBe('https://mybusiness.googleapis.com/v4/accounts/1/locations/2/foodMenus')
    expect(init.method).toBe('PATCH')
    expect(init.headers.Authorization).toBe('Bearer tok')
    expect(JSON.parse(init.body).menus[0].sections).toHaveLength(1)
  })

  it('never sends an empty menu', async () => {
    load.mockResolvedValue({ items: [], categoryNames: ['Sides'] })
    expect(await syncGoogleMenu()).toEqual({ status: 'empty' })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('reports a refusal from Google', async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ access_token: 'tok' })).mockResolvedValueOnce(new Response('quota', { status: 429 }))
    await expect(syncGoogleMenu()).rejects.toThrow('menu update failed (429)')
  })

  it('cron refuses callers without the secret, including when none is set', async () => {
    const call = (auth?: string) => GET(new NextRequest('https://x.test/api/cron/google-menu', { headers: auth ? { authorization: auth } : {} }))
    vi.stubEnv('CRON_SECRET', '')
    expect((await call('Bearer ')).status).toBe(401)
    vi.stubEnv('CRON_SECRET', 's')
    expect((await call('Bearer wrong')).status).toBe(401)
    vi.stubEnv('GOOGLE_BUSINESS_CLIENT_ID', '')
    expect(await (await call('Bearer s')).json()).toEqual({ status: 'off' })
  })
})
