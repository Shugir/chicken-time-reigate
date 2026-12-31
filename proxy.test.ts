import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

const { mockGetUser, mockReadMaintenanceState, mockGetStaffUser } = vi.hoisted(() => ({
  mockGetUser: vi.fn(),
  mockReadMaintenanceState: vi.fn(),
  mockGetStaffUser: vi.fn(),
}))

vi.mock('@supabase/ssr', () => ({
  createServerClient: vi.fn(() => ({
    auth: { getUser: mockGetUser },
  })),
}))

// The gate's two fact-gatherers. The decision itself lives in lib/maintenance/gate.ts and
// is tested exhaustively there; here we pin how proxy.ts wires their answers together.
vi.mock('@/lib/maintenance/state', () => ({
  readMaintenanceState: mockReadMaintenanceState,
}))
vi.mock('@/lib/maintenance/staff', () => ({
  getStaffUser: mockGetStaffUser,
}))

// Next.js 16's `proxy` file convention replaced `middleware`; the behaviour must not
// change, so these are the same cases the old middleware tests pinned.
import { proxy, config } from './proxy'

const req = (path: string) => new NextRequest(`http://localhost${path}`)

describe('proxy', () => {
  beforeEach(() => {
    mockGetUser.mockReset()
    mockReadMaintenanceState.mockReset()
    mockGetStaffUser.mockReset()
    mockReadMaintenanceState.mockResolvedValue(false)
    mockGetStaffUser.mockResolvedValue(false)
  })

  it('redirects unauthenticated requests to /sign-in', async () => {
    mockGetUser.mockResolvedValue({ data: { user: null } })

    const res = await proxy(req('/admin/dashboard'))

    expect(res.status).toBe(307)
    expect(res.headers.get('location')).toBe('http://localhost/sign-in?next=%2Fadmin%2Fdashboard')
  })

  it('remembers which installed app was opened', async () => {
    mockGetUser.mockResolvedValue({ data: { user: null } })

    const res = await proxy(req('/ops?source=pwa'))

    expect(res.headers.get('location')).toBe('http://localhost/sign-in?next=%2Fops%3Fsource%3Dpwa')
  })

  it('lets authenticated requests through without redirecting', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { email: 'staff@newchickentime.com' } } })

    const res = await proxy(req('/admin/dashboard'))

    expect(res.headers.get('location')).toBeNull()
  })

  it('protects the expected route groups', () => {
    // One catch-all pattern replaces the route list, because the maintenance gate has to
    // run on storefront pages too; proxy.ts decides which paths still need a session.
    expect(config.matcher).toHaveLength(1)
    expect(String(config.matcher[0])).toContain('_next/static')
  })

  it('redirects every protected route it matches, not just /admin', async () => {
    mockGetUser.mockResolvedValue({ data: { user: null } })

    for (const path of ['/admin/dispatch', '/kitchen', '/account', '/driver/me']) {
      const res = await proxy(req(path))
      expect(res.status).toBe(307)
      expect(res.headers.get('location')).toBe(`http://localhost/sign-in?next=${encodeURIComponent(path)}`)
    }
  })

  it('leaves storefront pages alone while maintenance is off', async () => {
    mockGetUser.mockResolvedValue({ data: { user: null } })

    for (const path of ['/', '/order', '/deals']) {
      const res = await proxy(req(path))
      expect(res.status).toBe(200)
      expect(res.headers.get('x-middleware-rewrite')).toBeNull()
    }
  })

  describe('with maintenance on', () => {
    beforeEach(() => {
      mockReadMaintenanceState.mockResolvedValue(true)
      mockGetUser.mockResolvedValue({ data: { user: null } })
    })

    it('rewrites a guest storefront request to /maintenance with 503 and crawl headers', async () => {
      const res = await proxy(req('/order'))

      expect(res.status).toBe(503)
      expect(res.headers.get('x-middleware-rewrite')).toBe('http://localhost/maintenance')
      expect(res.headers.get('retry-after')).toBe('3600')
      expect(res.headers.get('cache-control')).toBe('no-store')
      expect(res.headers.get('x-robots-tag')).toBe('noindex, nofollow')
    })

    it('answers a customer checkout POST with the maintenance body', async () => {
      const res = await proxy(req('/api/checkout'))

      expect(res.status).toBe(503)
      expect(await res.json()).toEqual({
        error: 'maintenance_mode',
        message: 'Store is currently under maintenance.',
      })
    })

    it('never blocks the sign-in page or the settings endpoint', async () => {
      for (const path of ['/sign-in', '/api/store-settings', '/api/webhook', '/favicon.ico']) {
        expect((await proxy(req(path))).status, path).toBe(200)
      }
    })

    it('lets a staff member through the storefront', async () => {
      mockGetUser.mockResolvedValue({ data: { user: { email: 'admin@chickentime.local' } } })
      mockGetStaffUser.mockResolvedValue(true)

      const res = await proxy(req('/order'))

      expect(res.status).toBe(200)
      expect(res.headers.get('x-middleware-rewrite')).toBeNull()
    })

    it('treats a signed-in customer as not staff', async () => {
      mockGetUser.mockResolvedValue({ data: { user: { email: 'customer@example.com' } } })
      mockGetStaffUser.mockResolvedValue(false)

      expect((await proxy(req('/order'))).status).toBe(503)
    })
  })

  it('fails open when the settings read fails', async () => {
    mockReadMaintenanceState.mockResolvedValue(false)
    mockGetUser.mockResolvedValue({ data: { user: null } })

    expect((await proxy(req('/'))).status).toBe(200)
  })

  it('sends a stray /maintenance visit home while the shop is open', async () => {
    mockGetUser.mockResolvedValue({ data: { user: null } })

    const res = await proxy(req('/maintenance'))

    expect(res.status).toBe(307)
    expect(res.headers.get('location')).toBe('http://localhost/')
  })

  it('lets staff preview /maintenance?preview=1 while the shop is open', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { email: 'admin@chickentime.local' } } })
    mockGetStaffUser.mockResolvedValue(true)

    const res = await proxy(req('/maintenance?preview=1'))

    expect(res.status).toBe(200)
    expect(res.headers.get('location')).toBeNull()
  })
})
