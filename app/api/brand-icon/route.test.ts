import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { NextRequest } from 'next/server'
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

const SUPABASE = 'https://abc.supabase.co'
const LOGO = `${SUPABASE}/storage/v1/object/public/brand/logos/logo?t=42`
const req = (v?: string) => new NextRequest(`https://newchickentime.com/api/brand-icon${v ? `?v=${v}` : ''}`)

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
  it('serves the saved logo with its content type and a long cache for the current version', async () => {
    row = { logo_url: LOGO }
    fetchMock.mockResolvedValue(new Response(new Uint8Array([1, 2, 3]), { headers: { 'content-type': 'image/png' } }))

    const res = await GET(req(brandLogoVersion(LOGO)))

    expect(fetchMock).toHaveBeenCalledWith(LOGO, expect.objectContaining({ redirect: 'error' }))
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('image/png')
    expect(res.headers.get('cache-control')).toBe('public, max-age=31536000, immutable')
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3]))
  })

  it('caches briefly when the requested version is stale', async () => {
    row = { logo_url: LOGO }
    fetchMock.mockResolvedValue(new Response(new Uint8Array([1]), { headers: { 'content-type': 'image/webp' } }))
    const res = await GET(req('old'))
    expect(res.headers.get('cache-control')).toBe('public, max-age=300, s-maxage=300')
  })

  it('redirects to the default icon when no logo is set', async () => {
    const res = await GET(req('default'))
    expect(res.status).toBe(307)
    expect(res.headers.get('location')).toBe('https://newchickentime.com/brand-icon-default.png')
    expect(res.headers.get('cache-control')).toBe('public, max-age=31536000, immutable')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('never fetches a logo URL outside the project storage (SSRF guard)', async () => {
    row = { logo_url: 'http://169.254.169.254/latest/meta-data' }
    const res = await GET(req())
    expect(res.status).toBe(307)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('falls back when the upstream is not an image or fails', async () => {
    row = { logo_url: LOGO }
    fetchMock.mockResolvedValueOnce(new Response('<html>', { headers: { 'content-type': 'text/html' } }))
    expect((await GET(req())).status).toBe(307)
    fetchMock.mockRejectedValueOnce(new Error('timeout'))
    expect((await GET(req())).status).toBe(307)
  })
})
