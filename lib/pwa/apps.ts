/**
 * The four installable apps served from one domain: the customer storefront, the admin
 * back office, the kitchen + dispatch screen (/ops) and the driver board.
 *
 * Pure: the manifest route handlers, the layouts' metadata, the icon route and the tests
 * all read the same table, so an app's id, scope and icons can never drift apart.
 */
import type { Metadata } from 'next'
import { brandIcons, brandLogoVersion } from '@/lib/brand-logo'

export type PwaAppKey = 'customer' | 'admin' | 'kitchen' | 'driver'
export type PwaIconSize = 192 | 512
export type PwaIconPurpose = 'any' | 'maskable'

export interface PwaApp {
  key: PwaAppKey
  name: string
  shortName: string
  id: string
  startUrl: string
  scope: string
  manifestPath: string
  /** Corner pill on the icon; the customer app has none. */
  badge: string | null
  description: string
}

export const PWA_APPS: Record<PwaAppKey, PwaApp> = {
  customer: {
    key: 'customer', name: 'New Chicken Time', shortName: 'New Chicken Time',
    id: '/?app=customer', startUrl: '/deals?source=pwa', scope: '/',
    manifestPath: '/manifest.webmanifest', badge: null,
    description: 'Order fresh, crispy chicken for delivery or collection.',
  },
  admin: {
    key: 'admin', name: 'CT Admin', shortName: 'CT Admin',
    id: '/admin', startUrl: '/admin?source=pwa', scope: '/admin',
    manifestPath: '/admin/manifest.webmanifest', badge: 'ADMIN',
    description: 'Back office: menu, orders, reports and settings.',
  },
  kitchen: {
    key: 'kitchen', name: 'CT Kitchen', shortName: 'CT Kitchen',
    id: '/ops', startUrl: '/ops?source=pwa', scope: '/ops',
    manifestPath: '/ops/manifest.webmanifest', badge: 'KITCHEN',
    description: 'Kitchen display and live dispatch board.',
  },
  driver: {
    key: 'driver', name: 'CT Driver', shortName: 'CT Driver',
    id: '/driver', startUrl: '/driver?source=pwa', scope: '/driver',
    manifestPath: '/driver/manifest.webmanifest', badge: 'DRIVER',
    description: 'Delivery runs, stops and navigation for drivers.',
  },
}

export const PWA_ICON_PATH = '/api/pwa-icon'
export const PWA_ICON_SIZES: readonly PwaIconSize[] = [192, 512]
export const PWA_ICON_PURPOSES: readonly PwaIconPurpose[] = ['any', 'maskable']
/** Apple touch icons have no maskable purpose; iOS rounds the corners itself. */
export const APPLE_TOUCH_SIZE = 180

/** Opaque surface behind every app icon (the dark hospitality base). */
export const PWA_BACKGROUND = '#0f0d0d'
/** Browser chrome / title bar colour. */
export const PWA_THEME = '#0f0d0d'

export function pwaIconUrl(app: PwaAppKey, size: PwaIconSize | typeof APPLE_TOUCH_SIZE, purpose: PwaIconPurpose, version: string): string {
  return `${PWA_ICON_PATH}?app=${app}&size=${size}&purpose=${purpose}&v=${version}`
}

export interface WebManifest {
  id: string
  name: string
  short_name: string
  description: string
  start_url: string
  scope: string
  display: 'standalone'
  orientation: 'any'
  background_color: string
  theme_color: string
  icons: { src: string; sizes: string; type: 'image/png'; purpose: PwaIconPurpose }[]
  screenshots: { src: string; sizes: string; type: 'image/png'; form_factor: PwaScreenshotForm; label: string }[]
}

/** Install-dialog previews ("Richer PWA install UI"): one wide (desktop), one narrow (phone). */
export const PWA_SCREENSHOT_PATH = '/api/pwa-screenshot'
export type PwaScreenshotForm = 'wide' | 'narrow'
export const PWA_SCREENSHOT_SIZES: Record<PwaScreenshotForm, { width: number; height: number }> = {
  wide: { width: 1280, height: 720 },
  narrow: { width: 540, height: 960 },
}

export function pwaScreenshotUrl(app: PwaAppKey, form: PwaScreenshotForm, version: string): string {
  return `${PWA_SCREENSHOT_PATH}?app=${app}&form=${form}&v=${version}`
}

/** The manifest for one app. `logoUrl` only feeds the icon cache-buster. */
export function buildManifest(key: PwaAppKey, logoUrl: string | null | undefined, storeName: string): WebManifest {
  const app = PWA_APPS[key]
  const v = brandLogoVersion(logoUrl)
  return {
    id: app.id,
    name: app.name,
    short_name: app.shortName,
    description: `${storeName} — ${app.description}`,
    start_url: app.startUrl,
    scope: app.scope,
    display: 'standalone',
    orientation: 'any',
    background_color: PWA_BACKGROUND,
    theme_color: PWA_THEME,
    icons: PWA_ICON_PURPOSES.flatMap((purpose) =>
      PWA_ICON_SIZES.map((size) => ({
        src: pwaIconUrl(key, size, purpose, v),
        sizes: `${size}x${size}`,
        type: 'image/png' as const,
        purpose,
      })),
    ),
    screenshots: (['wide', 'narrow'] as const).map((form) => ({
      src: pwaScreenshotUrl(key, form, v),
      sizes: `${PWA_SCREENSHOT_SIZES[form].width}x${PWA_SCREENSHOT_SIZES[form].height}`,
      type: 'image/png' as const,
      form_factor: form,
      label: `${app.name} on ${form === 'wide' ? 'desktop' : 'mobile'}`,
    })),
  }
}

/**
 * Layout metadata for one app: its single manifest link, iOS home-screen settings and an
 * app-specific Apple touch icon. A nested layout's `manifest` and `icons` replace the
 * root's, so /admin, /ops and /driver each render exactly one manifest link.
 */
export function pwaMetadata(key: PwaAppKey, logoUrl: string | null | undefined): Pick<Metadata, 'manifest' | 'appleWebApp' | 'icons'> {
  const app = PWA_APPS[key]
  const brand = brandIcons(logoUrl)
  return {
    manifest: app.manifestPath,
    appleWebApp: { capable: true, title: app.name, statusBarStyle: 'default' },
    icons: {
      icon: brand.icon,
      shortcut: brand.shortcut,
      apple: [{ url: pwaIconUrl(key, APPLE_TOUCH_SIZE, 'any', brandLogoVersion(logoUrl)), sizes: `${APPLE_TOUCH_SIZE}x${APPLE_TOUCH_SIZE}`, type: 'image/png' }],
    },
  }
}

export type PwaIconParams = { app: PwaAppKey; size: PwaIconSize | typeof APPLE_TOUCH_SIZE; purpose: PwaIconPurpose; version: string | null }

const VERSION_RE = /^[a-z0-9]{1,16}$/
const ALLOWED_KEYS = new Set(['app', 'size', 'purpose', 'v'])

/**
 * Strict parse of /api/pwa-icon's query. Every parameter is required except `v`, each
 * appears once, and anything unknown is refused, so the route only ever renders one of a
 * small fixed set of images.
 */
export function parsePwaIconParams(params: URLSearchParams): PwaIconParams | null {
  const keys = [...params.keys()]
  if (keys.some((k) => !ALLOWED_KEYS.has(k))) return null
  if (new Set(keys).size !== keys.length) return null

  const app = params.get('app')
  const size = params.get('size')
  const purpose = params.get('purpose')
  const version = params.get('v')

  if (!app || !Object.prototype.hasOwnProperty.call(PWA_APPS, app)) return null
  if (size !== '192' && size !== '512' && size !== String(APPLE_TOUCH_SIZE)) return null
  if (purpose !== 'any' && purpose !== 'maskable') return null
  if (version !== null && !VERSION_RE.test(version)) return null

  return { app: app as PwaAppKey, size: Number(size) as PwaIconParams['size'], purpose, version }
}

export type PwaScreenshotParams = { app: PwaAppKey; form: PwaScreenshotForm; version: string | null }
const SCREENSHOT_KEYS = new Set(['app', 'form', 'v'])

/** Strict parse of /api/pwa-screenshot's query, same rules as the icon route. */
export function parsePwaScreenshotParams(params: URLSearchParams): PwaScreenshotParams | null {
  const keys = [...params.keys()]
  if (keys.some((k) => !SCREENSHOT_KEYS.has(k))) return null
  if (new Set(keys).size !== keys.length) return null
  const app = params.get('app')
  const form = params.get('form')
  const version = params.get('v')
  if (!app || !Object.prototype.hasOwnProperty.call(PWA_APPS, app)) return null
  if (form !== 'wide' && form !== 'narrow') return null
  if (version !== null && !VERSION_RE.test(version)) return null
  return { app: app as PwaAppKey, form, version }
}

/** Paths every install needs without a session or an open shop. */
export const PWA_PUBLIC_PATHS: readonly string[] = [
  ...Object.values(PWA_APPS).map((a) => a.manifestPath),
  PWA_ICON_PATH,
  PWA_SCREENSHOT_PATH,
  '/sw.js',
  '/offline',
]
