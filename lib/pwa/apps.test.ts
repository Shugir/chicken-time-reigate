import { describe, it, expect } from 'vitest'
import { brandLogoVersion } from '@/lib/brand-logo'
import {
  buildManifest, parsePwaIconParams, pwaMetadata, PWA_APPS, PWA_PUBLIC_PATHS, type PwaAppKey,
} from './apps'

const LOGO = 'https://abc.supabase.co/storage/v1/object/public/brand/logos/logo?t=42'
const V = brandLogoVersion(LOGO)

const EXPECTED: Record<PwaAppKey, { name: string; id: string; start_url: string; scope: string; path: string }> = {
  customer: { name: 'Chicken Time', id: '/?app=customer', start_url: '/deals?source=pwa', scope: '/', path: '/manifest.webmanifest' },
  admin: { name: 'CT Admin', id: '/admin', start_url: '/admin?source=pwa', scope: '/admin', path: '/admin/manifest.webmanifest' },
  kitchen: { name: 'CT Kitchen', id: '/ops', start_url: '/ops?source=pwa', scope: '/ops', path: '/ops/manifest.webmanifest' },
  driver: { name: 'CT Driver', id: '/driver', start_url: '/driver?source=pwa', scope: '/driver', path: '/driver/manifest.webmanifest' },
}

describe.each(Object.entries(EXPECTED))('%s manifest', (key, want) => {
  const m = buildManifest(key as PwaAppKey, LOGO, 'Chicken Time Reigate')

  it('has its own id, scope, start_url and name', () => {
    expect(m).toMatchObject({ id: want.id, start_url: want.start_url, scope: want.scope, name: want.name, display: 'standalone' })
    expect(PWA_APPS[key as PwaAppKey].manifestPath).toBe(want.path)
  })

  it('start_url sits inside its scope', () => {
    expect(m.start_url.startsWith(m.scope)).toBe(true)
  })

  it('lists any + maskable icons at 192 and 512, versioned by the live logo', () => {
    expect(m.icons.map((i) => `${i.purpose}:${i.sizes}`).sort()).toEqual(['any:192x192', 'any:512x512', 'maskable:192x192', 'maskable:512x512'])
    for (const icon of m.icons) {
      expect(icon.type).toBe('image/png')
      const url = new URL(icon.src, 'https://x')
      expect(url.pathname).toBe('/api/pwa-icon')
      expect(url.searchParams.get('app')).toBe(key)
      expect(url.searchParams.get('v')).toBe(V)
      expect(parsePwaIconParams(url.searchParams)).not.toBeNull()
    }
  })
})

it('every app id is distinct, so the four installs never merge', () => {
  const ids = Object.keys(PWA_APPS).map((k) => buildManifest(k as PwaAppKey, null, 'x').id)
  expect(new Set(ids).size).toBe(4)
})

it('a logo change changes every icon URL', () => {
  const before = buildManifest('admin', null, 'x').icons[0].src
  const after = buildManifest('admin', LOGO, 'x').icons[0].src
  expect(before).toContain('v=default')
  expect(after).not.toBe(before)
})

describe('pwaMetadata', () => {
  it.each(Object.entries(EXPECTED))('%s: one manifest link, iOS web-app tags, own apple icon', (key, want) => {
    const meta = pwaMetadata(key as PwaAppKey, LOGO)
    expect(meta.manifest).toBe(want.path)
    expect(meta.appleWebApp).toEqual({ capable: true, title: want.name, statusBarStyle: 'default' })
    const apple = (meta.icons as { apple: { url: string }[] }).apple[0].url
    expect(apple).toBe(`/api/pwa-icon?app=${key}&size=180&purpose=any&v=${V}`)
  })
})

describe('parsePwaIconParams', () => {
  const p = (q: string) => parsePwaIconParams(new URLSearchParams(q))

  it('accepts every app, size and purpose', () => {
    expect(p('app=kitchen&size=512&purpose=maskable&v=abc123')).toEqual({ app: 'kitchen', size: 512, purpose: 'maskable', version: 'abc123' })
    expect(p('app=customer&size=192&purpose=any')).toEqual({ app: 'customer', size: 192, purpose: 'any', version: null })
    expect(p('app=driver&size=180&purpose=any')?.size).toBe(180)
  })

  it.each([
    '', 'app=admin&size=192', 'app=admin&purpose=any', 'size=192&purpose=any',
    'app=root&size=192&purpose=any', 'app=__proto__&size=192&purpose=any', 'app=constructor&size=192&purpose=any',
    'app=admin&size=193&purpose=any', 'app=admin&size=0192&purpose=any', 'app=admin&size=1e3&purpose=any',
    'app=admin&size=192&purpose=monochrome', 'app=ADMIN&size=192&purpose=any',
    'app=admin&size=192&purpose=any&v=../x', 'app=admin&size=192&purpose=any&v=' + 'a'.repeat(17),
    'app=admin&app=driver&size=192&purpose=any', 'app=admin&size=192&purpose=any&logo=http://x',
  ])('rejects %j', (q) => expect(p(q)).toBeNull())
})

it('public PWA paths cover the four manifests, icons, screenshots, worker and offline page', () => {
  expect([...PWA_PUBLIC_PATHS].sort()).toEqual([
    '/admin/manifest.webmanifest', '/api/pwa-icon', '/api/pwa-screenshot', '/driver/manifest.webmanifest',
    '/manifest.webmanifest', '/offline', '/ops/manifest.webmanifest', '/sw.js',
  ])
})
