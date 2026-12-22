import { describe, it, expect } from 'vitest'
import {
  canSkipIdentityLookup,
  decideMaintenanceAccess,
  hasSupabaseSessionCookie,
  isAlwaysAllowed,
  isPwaPublicPath,
  isPreview,
  MAINTENANCE_HEADERS,
  DEFAULT_MAINTENANCE_MESSAGE,
  type MaintenanceGateInput,
} from './gate'

const input = (over: Partial<MaintenanceGateInput> = {}): MaintenanceGateInput => ({
  pathname: '/',
  search: '',
  maintenanceOn: false,
  signedIn: false,
  isStaff: false,
  ...over,
})

const ON = { maintenanceOn: true }

describe('maintenance gate — shop open', () => {
  it.each(['/', '/order', '/deals', '/checkout', '/account', '/track', '/api/checkout'])(
    'leaves %s untouched for a guest',
    (pathname) => {
      expect(decideMaintenanceAccess(input({ pathname }))).toEqual({ type: 'allow' })
    },
  )

  it('leaves every route untouched for a customer and a staff member alike', () => {
    for (const who of [{ signedIn: true }, { signedIn: true, isStaff: true }]) {
      expect(decideMaintenanceAccess(input({ pathname: '/admin/settings', ...who })))
        .toEqual({ type: 'allow' })
    }
  })

  it.each([
    ['a guest', { signedIn: false }],
    ['a customer', { signedIn: true }],
    ['staff without preview', { signedIn: true, isStaff: true }],
  ])('sends %s away from /maintenance', (_label, who) => {
    expect(decideMaintenanceAccess(input({ pathname: '/maintenance', ...who })))
      .toEqual({ type: 'redirect', to: '/' })
  })

  it('lets staff preview /maintenance?preview=1 while the shop is open', () => {
    expect(decideMaintenanceAccess(input({
      pathname: '/maintenance', search: 'preview=1', signedIn: true, isStaff: true,
    }))).toEqual({ type: 'allow' })
  })

  it('does not let a customer reach the preview page', () => {
    expect(decideMaintenanceAccess(input({
      pathname: '/maintenance', search: 'preview=1', signedIn: true, isStaff: false,
    }))).toEqual({ type: 'redirect', to: '/' })
  })
})

describe('maintenance gate — shop closed', () => {
  it.each(['/', '/order', '/deals', '/deals/some-id', '/checkout', '/account', '/track', '/admin', '/kitchen', '/driver'])(
    'rewrites %s to the maintenance page for a guest',
    (pathname) => {
      expect(decideMaintenanceAccess(input({ pathname, ...ON })))
        .toEqual({ type: 'rewrite' })
    },
  )

  it('rewrites storefront routes for a signed-in customer', () => {
    expect(decideMaintenanceAccess(input({ pathname: '/order', signedIn: true, ...ON })))
      .toEqual({ type: 'rewrite' })
  })

  it.each([
    '/maintenance',
    '/sign-in',
    '/forgot-password',
    '/reset-password',
    '/auth/callback',
    '/api/auth/signout',
    '/api/store-settings',
    '/api/webhook',
    '/api/webhook/stripe',
    '/_next/static/chunks/app.js',
    '/_next/image',
    '/favicon.ico',
    '/robots.txt',
    '/sitemap.xml',
    '/chicken-time-logo_v1.png',
    '/fonts/inter.woff2',
    '/unsubscribe',
    '/api/unsubscribe',
  ])('always allows %s while closed', (pathname) => {
    expect(decideMaintenanceAccess(input({ pathname, ...ON })))
      .toEqual({ type: 'allow' })
  })

  it('allows the maintenance page itself so the rewrite has somewhere to land', () => {
    expect(isAlwaysAllowed('/maintenance')).toBe(true)
  })

  it('does not treat a lookalike prefix as allowed', () => {
    expect(isAlwaysAllowed('/api/authornot')).toBe(false)
    expect(isAlwaysAllowed('/api/store-settings-export')).toBe(true)
    expect(decideMaintenanceAccess(input({ pathname: '/api/admin/store-settings', ...ON })))
      .toEqual({ type: 'rewrite' })
  })

  describe('admin bypass', () => {
    it.each(['/', '/order', '/deals', '/checkout', '/admin/settings', '/kitchen', '/admin/dispatch'])(
      'lets a signed-in staff member through %s',
      (pathname) => {
        expect(decideMaintenanceAccess(input({ pathname, signedIn: true, isStaff: true, ...ON })))
          .toEqual({ type: 'allow' })
      },
    )

    it('does not bypass for a signed-in customer', () => {
      expect(decideMaintenanceAccess(input({ pathname: '/admin/settings', signedIn: true, isStaff: false, ...ON })))
        .toEqual({ type: 'rewrite' })
    })

    it('does not bypass on a stale staff flag without a session', () => {
      expect(decideMaintenanceAccess(input({ pathname: '/order', signedIn: false, isStaff: true, ...ON })))
        .toEqual({ type: 'rewrite' })
    })

    it('shows staff the closed page when they visit /maintenance without preview', () => {
      expect(decideMaintenanceAccess(input({ pathname: '/maintenance', signedIn: true, isStaff: true, ...ON })))
        .toEqual({ type: 'rewrite' })
    })
  })

  describe('checkout submission', () => {
    it('refuses a guest checkout with 503 and the maintenance body', () => {
      expect(decideMaintenanceAccess(input({ pathname: '/api/checkout', ...ON }))).toEqual({
        type: 'reject',
        status: 503,
        body: { error: 'maintenance_mode', message: 'Store is currently under maintenance.' },
      })
    })

    it('refuses a signed-in customer checkout', () => {
      expect(decideMaintenanceAccess(input({ pathname: '/api/checkout', signedIn: true, ...ON })).type)
        .toBe('reject')
    })

    it('lets a staff member test checkout', () => {
      expect(decideMaintenanceAccess(input({ pathname: '/api/checkout', signedIn: true, isStaff: true, ...ON })))
        .toEqual({ type: 'allow' })
    })

    it('leaves checkout alone while the shop is open', () => {
      expect(decideMaintenanceAccess(input({ pathname: '/api/checkout' }))).toEqual({ type: 'allow' })
    })
  })
})

describe('maintenance gate — helpers', () => {
  it('reads preview from anywhere in the query string', () => {
    expect(isPreview('preview=1')).toBe(true)
    expect(isPreview('a=b&preview=1')).toBe(true)
    expect(isPreview('preview=0')).toBe(false)
    expect(isPreview('')).toBe(false)
  })

  it('pins the 503 headers', () => {
    expect(MAINTENANCE_HEADERS).toEqual({
      'Retry-After': '3600',
      'Cache-Control': 'no-store',
      'X-Robots-Tag': 'noindex, nofollow',
    })
  })

  it('has a warm default message', () => {
    expect(DEFAULT_MAINTENANCE_MESSAGE).toContain('check back shortly')
  })
})

describe('proxy identity fast path', () => {
  const skip = (over: Partial<{ pathname: string; maintenanceOn: boolean; hasSessionCookie: boolean }>) =>
    canSkipIdentityLookup({ pathname: '/', maintenanceOn: false, hasSessionCookie: false, ...over })

  it('skips auth on an anonymous public storefront request while the shop is open', () => {
    for (const pathname of ['/', '/order', '/deals', '/deals/some-id', '/checkout', '/track', '/contact']) {
      expect(skip({ pathname }), pathname).toBe(true)
    }
  })

  it('skips auth for RSC data requests', () => {
    expect(skip({ pathname: '/_next/data/build/order.json' })).toBe(true)
  })

  it.each(['/admin', '/admin/settings', '/kitchen', '/account', '/account/rewards', '/driver', '/driver/dashboard', '/ops', '/ops/anything'])(
    'never skips auth on the protected route %s',
    (pathname) => {
      expect(skip({ pathname })).toBe(false)
    },
  )

  it('never skips auth while Maintenance Mode is on, because the staff bypass needs an identity', () => {
    expect(skip({ pathname: '/order', maintenanceOn: true })).toBe(false)
  })

  it('never skips auth while a session cookie is present, because getUser refreshes the token', () => {
    expect(skip({ pathname: '/order', hasSessionCookie: true })).toBe(false)
  })

  it('never skips auth on /maintenance, so a staff ?preview=1 visit is recognised', () => {
    expect(skip({ pathname: '/maintenance' })).toBe(false)
  })

  it('is not fooled by a path that merely starts with a protected name', () => {
    expect(skip({ pathname: '/orders' })).toBe(true)
    expect(skip({ pathname: '/administrators' })).toBe(true)
    expect(skip({ pathname: '/kitchenware' })).toBe(true)
  })
})

describe('supabase session cookie detection', () => {
  it('detects the unsplit auth-token cookie', () => {
    expect(hasSupabaseSessionCookie([{ name: 'sb-abcdefgh-auth-token' }])).toBe(true)
  })

  it('detects a chunked auth-token cookie', () => {
    expect(hasSupabaseSessionCookie([
      { name: 'theme' },
      { name: 'sb-abcdefgh-auth-token.0' },
      { name: 'sb-abcdefgh-auth-token.1' },
    ])).toBe(true)
  })

  it('ignores unrelated cookies', () => {
    expect(hasSupabaseSessionCookie([{ name: 'theme' }, { name: 'cart' }])).toBe(false)
    expect(hasSupabaseSessionCookie([])).toBe(false)
  })
})

describe('installable apps (PWA)', () => {
  const PWA = [
    '/manifest.webmanifest', '/admin/manifest.webmanifest', '/ops/manifest.webmanifest',
    '/driver/manifest.webmanifest', '/api/pwa-icon', '/api/pwa-screenshot', '/sw.js', '/offline',
  ]

  it.each(PWA)('%s stays reachable while the shop is closed', (pathname) => {
    expect(isPwaPublicPath(pathname)).toBe(true)
    expect(decideMaintenanceAccess(input({ pathname, ...ON }))).toEqual({ type: 'allow' })
  })

  it.each(PWA)('%s needs no session lookup when the shop is open', (pathname) => {
    expect(canSkipIdentityLookup({ pathname, maintenanceOn: false, hasSessionCookie: false })).toBe(true)
  })

  it('only the exact files are public, never the apps themselves', () => {
    for (const pathname of ['/admin', '/ops', '/driver/dashboard', '/admin/manifest.webmanifest/x', '/ops/manifest']) {
      expect(isPwaPublicPath(pathname), pathname).toBe(false)
    }
    expect(decideMaintenanceAccess(input({ pathname: '/ops', ...ON }))).toEqual({ type: 'rewrite' })
  })
})
