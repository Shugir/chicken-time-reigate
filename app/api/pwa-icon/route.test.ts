import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { NextRequest } from 'next/server'
import sharp from 'sharp'
import { brandLogoVersion } from '@/lib/brand-logo'

let row: { logo_url: string | null } | null = null

vi.mock('@/lib/supabase-admin', () => ({
  supabaseAdmin: {
    from: () => {
      const q: Record<string, unknown> = {}
      q.select = () => q
      q.eq = () => q
      q.maybeSingle = async () => ({ data: row, error: null })
      return q
    },
  },
}))

import { GET } from './route'
import { GET as customerManifest } from '../../manifest.webmanifest/route'
import { GET as adminManifest } from '../../admin/manifest.webmanifest/route'
import { GET as opsManifest } from '../../ops/manifest.webmanifest/route'
import { GET as driverManifest } from '../../driver/manifest.webmanifest/route'
import { GET as swGET } from '../../sw.js/route'
import { GET as screenshotGET } from '../pwa-screenshot/route'
import { GET as offlineGET } from '../../offline/route'

const SUPABASE = 'https://abc.supabase.co'
const LOGO = `${SUPABASE}/storage/v1/object/public/brand/logos/logo?t=42`
const req = (q: string) => new NextRequest(`https://newchickentime.com/api/pwa-icon?${q}`)
const bytes = async (res: Response) => Buffer.from(await res.arrayBuffer())
const logoPng = () => sharp({ create: { width: 300, height: 100, channels: 4, background: '#FFC72C' } }).png().toBuffer()
/** RGB at (x, y) of a PNG. */
async function pixel(png: Buffer, x: number, y: number) {
  const { data, info } = await sharp(png).raw().toBuffer({ resolveWithObject: true })
  const i = (y * info.width + x) * info.channels
  return [data[i], data[i + 1], data[i + 2]]
}

const fetchMock = vi.fn()

beforeEach(() => {
  row = null
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', SUPABASE)
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

describe('GET /api/pwa-icon', () => {
  it.each([192, 512])('renders a %ipx opaque PNG with 200, never a redirect', async (size) => {
    const res = await GET(req(`app=customer&size=${size}&purpose=any`))
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('image/png')
    expect(res.headers.get('location')).toBeNull()
    const meta = await sharp(await bytes(res)).metadata()
    expect([meta.format, meta.width, meta.height, meta.hasAlpha]).toEqual(['png', size, size, false])
  })

  it.each([
    'app=admin&size=192', 'app=boss&size=192&purpose=any', 'app=admin&size=1024&purpose=any',
    'app=admin&size=192&purpose=badge', 'app=admin&size=192&purpose=any&v=..%2F', 'app=admin&size=192&purpose=any&x=1',
  ])('400 on invalid query %j, without touching storage', async (q) => {
    const res = await GET(req(q))
    expect(res.status).toBe(400)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('draws the saved logo from Store Settings, cached long for its version', async () => {
    row = { logo_url: LOGO }
    fetchMock.mockResolvedValue(new Response(await logoPng(), { headers: { 'content-type': 'image/png' } }))
    const res = await GET(req(`app=customer&size=512&purpose=any&v=${brandLogoVersion(LOGO)}`))
    expect(fetchMock).toHaveBeenCalledWith(LOGO, expect.objectContaining({ redirect: 'error' }))
    expect(res.headers.get('cache-control')).toBe('public, max-age=31536000, immutable')
    // Centre of the icon is the gold logo, not the dark background.
    expect(await pixel(await bytes(res), 256, 256)).toEqual([0xff, 0xc7, 0x2c])
  })

  it('falls back to the default icon when the logo URL is not allowed (SSRF guard)', async () => {
    const fallback = await bytes(await GET(req('app=admin&size=192&purpose=any')))
    row = { logo_url: 'http://169.254.169.254/latest/meta-data' }
    const res = await GET(req('app=admin&size=192&purpose=any'))
    expect(res.status).toBe(200)
    expect(fetchMock).not.toHaveBeenCalled()
    expect((await bytes(res)).equals(fallback)).toBe(true)
    expect(res.headers.get('cache-control')).toBe('public, max-age=60')
  })

  it('each staff app gets its own corner badge; the customer icon has none', async () => {
    const icons = await Promise.all(['customer', 'admin', 'kitchen', 'driver'].map(async (app) =>
      bytes(await GET(req(`app=${app}&size=512&purpose=any`)))))
    expect(new Set(icons.map((b) => b.toString('base64'))).size).toBe(4)
    // Right end cap of the bottom-right pill (padding, not a letter): crimson on staff icons,
    // plain background on the customer one.
    const probe = (b: Buffer) => pixel(b, 487, 459)
    expect(await probe(icons[0])).toEqual([0x0f, 0x0d, 0x0d])
    for (const staff of icons.slice(1)) expect(await probe(staff)).toEqual([0xe4, 0x00, 0x2b])
  })

  it('maskable keeps the badge inside the safe zone (corner stays background)', async () => {
    const png = await bytes(await GET(req('app=kitchen&size=512&purpose=maskable')))
    expect(await pixel(png, 512 - 24, 512 - 24)).toEqual([0x0f, 0x0d, 0x0d])
    // The pill is centred near the bottom, inside the 80% safe circle.
    expect(await pixel(png, 256, Math.round(512 * 0.83) - 6)).toEqual([0xe4, 0x00, 0x2b])
  })
})

describe('manifest routes', () => {
  it.each([
    ['customer', customerManifest, '/?app=customer', '/'],
    ['admin', adminManifest, '/admin', '/admin'],
    ['kitchen', opsManifest, '/ops', '/ops'],
    ['driver', driverManifest, '/driver', '/driver'],
  ] as const)('%s: JSON manifest with live logo version', async (app, get, id, scope) => {
    row = { logo_url: LOGO }
    const res = await get()
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toContain('application/manifest+json')
    const m = await res.json()
    expect(m).toMatchObject({ id, scope, display: 'standalone' })
    expect(m.icons).toHaveLength(4)
    for (const icon of m.icons) expect(icon.src).toContain(`app=${app}&`)
    expect(m.icons[0].src).toContain(`v=${brandLogoVersion(LOGO)}`)
    // "Richer PWA install UI": one wide and one narrow PNG screenshot, sizes declared.
    expect(m.screenshots).toEqual([
      expect.objectContaining({ sizes: '1280x720', type: 'image/png', form_factor: 'wide' }),
      expect.objectContaining({ sizes: '540x960', type: 'image/png', form_factor: 'narrow' }),
    ])
    for (const shot of m.screenshots) {
      expect(shot.src).toMatch(new RegExp(`^/api/pwa-screenshot\\?app=${app}&form=(wide|narrow)&v=${brandLogoVersion(LOGO)}$`))
      expect(shot.label).toBeTruthy()
    }
  })
})

describe('GET /api/pwa-screenshot', () => {
  const shot = (q: string) => screenshotGET(new NextRequest(`https://newchickentime.com/api/pwa-screenshot?${q}`))

  it.each([
    ['customer', 'wide', 1280, 720], ['admin', 'narrow', 540, 960],
    ['kitchen', 'wide', 1280, 720], ['driver', 'narrow', 540, 960],
  ] as const)('%s %s: 200 opaque PNG at exactly %ix%i', async (app, form, width, height) => {
    const res = await shot(`app=${app}&form=${form}`)
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('image/png')
    const meta = await sharp(await bytes(res)).metadata()
    expect([meta.format, meta.width, meta.height, meta.hasAlpha]).toEqual(['png', width, height, false])
  })

  it.each(['app=admin', 'app=boss&form=wide', 'app=admin&form=square', 'app=admin&form=wide&x=1', 'app=admin&form=wide&form=narrow'])(
    '400 on invalid query %j', async (q) => {
      expect((await shot(q)).status).toBe(400)
      expect(fetchMock).not.toHaveBeenCalled()
    })
})

describe('/sw.js and /offline', () => {
  it('serves the worker uncached, scoped to /', async () => {
    const res = swGET()
    expect(res.headers.get('cache-control')).toBe('no-cache, no-store, must-revalidate')
    expect(res.headers.get('content-type')).toContain('javascript')
    const src = await res.text()
    expect(src).toContain("request.mode !== 'navigate'")
    expect(src).toMatch(/addEventListener\('push'/)
    expect(src).toMatch(/addEventListener\('notificationclick'/)
    // The only thing ever put in a cache is the offline page.
    expect(src.match(/cache\.add\(|cache\.put\(|caches\.open\(/g)).toEqual(['caches.open(', 'cache.add('])
    expect(src).not.toMatch(/\/api\/|stripe|supabase/i)
  })

  it('offline page is self-contained HTML', async () => {
    const html = await offlineGET().text()
    expect(html).toContain("You're offline")
    expect(html).not.toMatch(/<link|<script src|_next/)
  })
})
