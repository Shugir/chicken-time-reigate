import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { NextRequest } from 'next/server'
import sharp from 'sharp'
import { brandLogoVersion } from '@/lib/brand-logo'
import { publicLogoFile } from '@/lib/brand-icon-server'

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
import { GET as faviconGET } from '../../favicon.ico/route'

const SUPABASE = 'https://abc.supabase.co'
const LOGO = `${SUPABASE}/storage/v1/object/public/brand/logos/logo?t=42`
const DEFAULT_BYTES = readFileSync(path.join(process.cwd(), 'public', 'brand-icon-default.png'))
const req = (v?: string) => new NextRequest(`https://newchickentime.com/api/brand-icon${v ? `?v=${v}` : ''}`)

/** A wide wordmark-shaped logo, like the one saved in production. */
const wideLogo = () => sharp({ create: { width: 300, height: 100, channels: 4, background: '#E4002B' } }).png().toBuffer()
const bytes = async (res: Response) => Buffer.from(await res.arrayBuffer())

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

describe('GET /api/brand-icon', () => {
  it('serves the saved logo as a 200 square PNG, cached long for the current version', async () => {
    row = { logo_url: LOGO }
    fetchMock.mockResolvedValue(new Response(await wideLogo(), { headers: { 'content-type': 'image/png' } }))

    const res = await GET(req(brandLogoVersion(LOGO)))

    expect(fetchMock).toHaveBeenCalledWith(LOGO, expect.objectContaining({ redirect: 'error' }))
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('image/png')
    expect(res.headers.get('cache-control')).toBe('public, max-age=31536000, immutable')
    const meta = await sharp(await bytes(res)).metadata()
    expect([meta.format, meta.width, meta.height]).toEqual(['png', 256, 256])
  })

  it('squares a webp logo and reports image/png', async () => {
    row = { logo_url: LOGO }
    const webp = await sharp(await wideLogo()).webp().toBuffer()
    fetchMock.mockResolvedValue(new Response(webp, { headers: { 'content-type': 'image/webp' } }))
    const res = await GET(req())
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('image/png')
    expect(res.headers.get('cache-control')).toBe('public, max-age=300, s-maxage=300')
  })

  it('serves the default icon from public/ with 200 when no logo is set', async () => {
    const res = await GET(req('default'))
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('image/png')
    expect(res.headers.get('location')).toBeNull()
    expect(res.headers.get('cache-control')).toBe('public, max-age=31536000, immutable')
    expect((await bytes(res)).equals(DEFAULT_BYTES)).toBe(true)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('reads a logo saved as a public path from disk', async () => {
    row = { logo_url: '/chicken-time-logo_v1.png' }
    const res = await GET(req())
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('image/png')
    expect((await sharp(await bytes(res)).metadata()).width).toBe(256)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('never fetches a logo URL outside the project storage (SSRF guard): default icon, short cache', async () => {
    row = { logo_url: 'http://169.254.169.254/latest/meta-data' }
    const res = await GET(req())
    expect(res.status).toBe(200)
    expect((await bytes(res)).equals(DEFAULT_BYTES)).toBe(true)
    expect(res.headers.get('cache-control')).toBe('public, max-age=60')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('falls back to the default icon when the upstream is not an image or fails', async () => {
    row = { logo_url: LOGO }
    fetchMock.mockResolvedValueOnce(new Response('<html>', { headers: { 'content-type': 'text/html' } }))
    const html = await GET(req(brandLogoVersion(LOGO)))
    expect(html.status).toBe(200)
    expect((await bytes(html)).equals(DEFAULT_BYTES)).toBe(true)
    // A failed load is never pinned for a year under the logo's version.
    expect(html.headers.get('cache-control')).toBe('public, max-age=60')

    fetchMock.mockRejectedValueOnce(new Error('timeout'))
    expect((await GET(req())).status).toBe(200)
  })
})

describe('GET /favicon.ico', () => {
  it('serves the same live brand icon', async () => {
    row = { logo_url: LOGO }
    fetchMock.mockResolvedValue(new Response(await wideLogo(), { headers: { 'content-type': 'image/png' } }))
    const res = await faviconGET()
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('image/png')
    expect(res.headers.get('cache-control')).toBe('public, max-age=300, s-maxage=300')
    expect((await sharp(await bytes(res)).metadata()).height).toBe(256)
  })
})

describe('publicLogoFile', () => {
  it('accepts image paths under public/', () => {
    expect(publicLogoFile('/images/logo.webp?t=1')?.type).toBe('image/webp')
    expect(publicLogoFile('/LOGOS.png')?.file).toBe(path.join(process.cwd(), 'public', 'LOGOS.png'))
  })

  it.each(['//evil.example/x.png', '/../.env.local', '/%2e%2e/%2e%2e/secret.png', '/KitchenAlert.mp3', 'logo.png', 'https://x/y.png'])(
    'rejects %s',
    (p) => expect(publicLogoFile(p)).toBeNull(),
  )
})
