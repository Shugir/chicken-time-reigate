/**
 * Install icons for the four apps, drawn from the live Store Settings logo.
 *
 * Every answer is a 200 PNG: the saved logo when it loads safely (same loader and SSRF
 * allow-list as /api/brand-icon), otherwise the bundled default. The logo sits on an
 * opaque brand square; maskable icons keep logo and badge inside the 80% safe circle so
 * a launcher's mask never clips them. Staff apps get a small crimson corner pill.
 */
import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { brandLogoVersion, customBrandLogo, DEFAULT_BRAND_ICON } from '@/lib/brand-logo'
import { defaultIcon, loadLogo, publicLogoFile, type IconImage } from '@/lib/brand-icon-server'
import { absoluteUrl, getSiteUrl } from '@/lib/seo/site-config'
import { PWA_APPS, PWA_BACKGROUND, PWA_SCREENSHOT_SIZES, type PwaIconParams, type PwaScreenshotParams } from './apps'

const BADGE_RED = '#E4002B'
const TIMEOUT_MS = 5000
const MAX_BYTES = 2 * 1024 * 1024

// 5×7 bitmap glyphs for the badge words, drawn as rects: librsvg on a serverless host
// may have no fonts at all, and text would render as nothing.
const GLYPHS: Record<string, string[]> = {
  A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
  C: ['01111', '10000', '10000', '10000', '10000', '10000', '01111'],
  D: ['11110', '10001', '10001', '10001', '10001', '10001', '11110'],
  E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
  H: ['10001', '10001', '10001', '11111', '10001', '10001', '10001'],
  I: ['11111', '00100', '00100', '00100', '00100', '00100', '11111'],
  K: ['10001', '10010', '10100', '11000', '10100', '10010', '10001'],
  M: ['10001', '11011', '10101', '10101', '10001', '10001', '10001'],
  N: ['10001', '11001', '10101', '10011', '10001', '10001', '10001'],
  R: ['11110', '10001', '10001', '11110', '10100', '10010', '10001'],
  T: ['11111', '00100', '00100', '00100', '00100', '00100', '00100'],
  V: ['10001', '10001', '10001', '10001', '10001', '01010', '00100'],
}
const PAD = 2 // cells of pill padding on each side

/** SVG for a crimson pill with the word in white block letters, `width` px wide. */
export function badgeSvg(word: string, width: number): { svg: string; width: number; height: number } {
  const textCells = word.length * 6 - 1
  const cell = Math.max(1, Math.floor(width / (textCells + PAD * 2)))
  const w = cell * (textCells + PAD * 2)
  const h = cell * (7 + PAD * 2)
  const rects: string[] = []
  ;[...word].forEach((ch, i) => {
    const glyph = GLYPHS[ch]
    if (!glyph) throw new Error(`No badge glyph for ${ch}`)
    glyph.forEach((row, y) => {
      for (let x = 0; x < 5; x++) {
        if (row[x] === '1') rects.push(`<rect x="${(PAD + i * 6 + x) * cell}" y="${(PAD + y) * cell}" width="${cell}" height="${cell}"/>`)
      }
    })
  })
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="${w}" height="${h}" rx="${h / 2}" fill="${BADGE_RED}"/><g fill="#fff">${rects.join('')}</g></svg>`
  return { svg, width: w, height: h }
}

/** A public/ file fetched over HTTP from our own site: the disk copy may not ship with this function. */
async function fetchSiteFile(publicPath: string): Promise<IconImage | null> {
  try {
    const res = await fetch(absoluteUrl(publicPath, getSiteUrl()), { redirect: 'error', signal: AbortSignal.timeout(TIMEOUT_MS) })
    const type = res.headers.get('content-type')?.split(';')[0].trim().toLowerCase() ?? ''
    if (!res.ok || !type.startsWith('image/')) return null
    const body = new Uint8Array(await res.arrayBuffer())
    return body.byteLength > 0 && body.byteLength <= MAX_BYTES ? { body, type } : null
  } catch {
    return null
  }
}

async function loadSavedLogo(logo: string | null): Promise<IconImage | null> {
  if (!logo) return null
  const saved = await loadLogo(logo, process.env.NEXT_PUBLIC_SUPABASE_URL)
  if (saved) return saved
  return publicLogoFile(logo) ? fetchSiteFile(logo.split(/[?#]/)[0]) : null
}

async function loadDefault(): Promise<IconImage | null> {
  try {
    return await defaultIcon()
  } catch {
    return fetchSiteFile(DEFAULT_BRAND_ICON)
  }
}

/** Draws one icon. `logo` null draws the background and badge only. */
export async function renderPwaIcon(params: Pick<PwaIconParams, 'app' | 'size' | 'purpose'>, logo: IconImage | null): Promise<Buffer> {
  const sharp = (await import('sharp')).default
  const { size, purpose } = params
  const badge = PWA_APPS[params.app].badge
  const maskable = purpose === 'maskable'

  // Logo box and centre: maskable keeps everything inside the 0.4·size safe radius.
  const box = Math.round(size * (maskable ? (badge ? 0.5 : 0.56) : 0.8))
  const centreY = size / 2 - (maskable && badge ? size * 0.06 : 0)
  const layers: { input: Buffer; left: number; top: number }[] = []

  if (logo) {
    try {
      const resized = await sharp(Buffer.from(logo.body))
        .resize(box, box, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
        .png()
        .toBuffer()
      layers.push({ input: resized, left: Math.round((size - box) / 2), top: Math.round(centreY - box / 2) })
    } catch (err) {
      console.error('[pwa-icon] could not draw the logo:', err)
    }
  }

  if (badge) {
    const pill = badgeSvg(badge, Math.round(size * (maskable ? 0.44 : 0.6)))
    const margin = Math.round(size * 0.04)
    const left = maskable ? Math.round((size - pill.width) / 2) : size - pill.width - margin
    const top = maskable ? Math.round(size * 0.83 - pill.height) : size - pill.height - margin
    layers.push({ input: Buffer.from(pill.svg), left, top })
  }

  const composed = await sharp({ create: { width: size, height: size, channels: 4, background: PWA_BACKGROUND } })
    .composite(layers)
    .png()
    .toBuffer()
  // A second pass because sharp applies composite last: flatten drops the alpha channel,
  // so launchers never show a transparent (black or white) halo.
  return sharp(composed).flatten({ background: PWA_BACKGROUND }).png().toBuffer()
}

/** Logo URL from Store Settings, or null (read failures included). */
async function readLogoUrl(): Promise<string | null> {
  try {
    const { data } = await supabaseAdmin.from('store_settings').select('logo_url').eq('id', 1).maybeSingle()
    return customBrandLogo(data?.logo_url)
  } catch (err) {
    console.error('[pwa-icon] store_settings read failed:', err)
    return null
  }
}

function cacheControl(logoUrl: string | null, saved: IconImage | null, version: string | null): string {
  // Long cache only for the current logo's version; a logo that failed to load is retried soon.
  if (logoUrl && !saved) return 'public, max-age=60'
  return version === brandLogoVersion(logoUrl) ? 'public, max-age=31536000, immutable' : 'public, max-age=300, s-maxage=300'
}

function pngResponse(body: Buffer, cache: string): NextResponse {
  return new NextResponse(new Uint8Array(body) as BodyInit, {
    headers: {
      'Content-Type': 'image/png',
      'Content-Length': String(body.byteLength),
      'Cache-Control': cache,
      'X-Content-Type-Options': 'nosniff',
    },
  })
}

export async function pwaIconResponse(params: PwaIconParams): Promise<NextResponse> {
  const logoUrl = await readLogoUrl()
  const saved = await loadSavedLogo(logoUrl)
  const body = await renderPwaIcon(params, saved ?? (await loadDefault()))
  return pngResponse(body, cacheControl(logoUrl, saved, params.version))
}

/**
 * An install-dialog preview: the app's icon (logo + badge) centred on the brand
 * background with a crimson bar, at the exact size the manifest declares. No text: the
 * server may have no fonts, and the dialog already shows the app's name.
 */
export async function renderPwaScreenshot(params: Pick<PwaScreenshotParams, 'app' | 'form'>, logo: IconImage | null): Promise<Buffer> {
  const sharp = (await import('sharp')).default
  const { width, height } = PWA_SCREENSHOT_SIZES[params.form]
  const iconSize = Math.round(Math.min(width, height) * 0.5)
  const icon = await sharp(await renderPwaIcon({ app: params.app, size: 512, purpose: 'any' }, logo))
    .resize(iconSize, iconSize)
    .png()
    .toBuffer()
  const bar = Math.max(8, Math.round(height * 0.012))
  const composed = await sharp({ create: { width, height, channels: 4, background: PWA_BACKGROUND } })
    .composite([
      { input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${bar}"><rect width="${width}" height="${bar}" fill="${BADGE_RED}"/></svg>`), left: 0, top: 0 },
      { input: icon, left: Math.round((width - iconSize) / 2), top: Math.round((height - iconSize) / 2) },
    ])
    .png()
    .toBuffer()
  return sharp(composed).flatten({ background: PWA_BACKGROUND }).png().toBuffer()
}

export async function pwaScreenshotResponse(params: PwaScreenshotParams): Promise<NextResponse> {
  const logoUrl = await readLogoUrl()
  const saved = await loadSavedLogo(logoUrl)
  const body = await renderPwaScreenshot(params, saved ?? (await loadDefault()))
  return pngResponse(body, cacheControl(logoUrl, saved, params.version))
}
