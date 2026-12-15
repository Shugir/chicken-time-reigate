/**
 * The favicon / Apple touch icon, built from the saved brand logo.
 *
 * Always answers 200 with image bytes (never a redirect): the saved logo when it can be
 * loaded safely, otherwise the bundled default read from public/. Logos are usually
 * wide wordmarks, which a browser squeezes into a 16×16 sliver, so raster logos are
 * padded onto a transparent square first.
 */
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { brandLogoVersion, customBrandLogo, DEFAULT_BRAND_ICON, isFetchableLogoUrl } from '@/lib/brand-logo'

const ICON_SIZE = 256
const MAX_BYTES = 2 * 1024 * 1024
const TIMEOUT_MS = 5000
const PUBLIC_DIR = path.join(process.cwd(), 'public')

const TYPE_BY_EXT: Record<string, string> = {
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp',
  '.gif': 'image/gif', '.ico': 'image/x-icon', '.svg': 'image/svg+xml',
}
const ALLOWED_TYPES = new Set([...Object.values(TYPE_BY_EXT), 'image/vnd.microsoft.icon'])
/** Formats sharp can square up; SVG and ICO are served as they are. */
const RASTER = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif'])

export interface IconImage { body: Uint8Array; type: string }

/**
 * A logo path under public/ (e.g. `/images/logo.png`), or null. Rejects `//host`,
 * traversal and unknown extensions, so it can only ever read an image in public/.
 */
export function publicLogoFile(logo: string): { file: string; type: string } | null {
  if (!logo.startsWith('/') || logo.startsWith('//')) return null
  const pathname = logo.split(/[?#]/)[0]
  const type = TYPE_BY_EXT[path.extname(pathname).toLowerCase()]
  if (!type) return null
  let decoded: string
  try { decoded = decodeURIComponent(pathname) } catch { return null }
  const file = path.join(PUBLIC_DIR, decoded)
  if (!file.startsWith(PUBLIC_DIR + path.sep)) return null
  return { file, type }
}

async function readPublic(file: string, type: string): Promise<IconImage | null> {
  try {
    const body = new Uint8Array(await readFile(file))
    return body.byteLength > 0 && body.byteLength <= MAX_BYTES ? { body, type } : null
  } catch {
    return null
  }
}

async function fetchRemote(url: string): Promise<IconImage | null> {
  try {
    const res = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(TIMEOUT_MS), cache: 'no-store' })
    const type = res.headers.get('content-type')?.split(';')[0].trim().toLowerCase() ?? ''
    if (!res.ok || !ALLOWED_TYPES.has(type)) return null
    const body = new Uint8Array(await res.arrayBuffer())
    return body.byteLength > 0 && body.byteLength <= MAX_BYTES ? { body, type } : null
  } catch (err) {
    console.error('[brand-icon] logo fetch failed:', err)
    return null
  }
}

/** The saved logo's bytes, or null when it is unset, unsafe or unreadable. */
export async function loadLogo(logo: string | null, supabaseUrl: string | undefined): Promise<IconImage | null> {
  if (!logo) return null
  const local = publicLogoFile(logo)
  if (local) return readPublic(local.file, local.type)
  return isFetchableLogoUrl(logo, supabaseUrl) ? fetchRemote(logo) : null
}

/** Pads a raster logo onto a transparent square PNG. Leaves anything else untouched. */
export async function squareIcon(img: IconImage): Promise<IconImage> {
  if (!RASTER.has(img.type)) return img
  try {
    const sharp = (await import('sharp')).default
    const body = await sharp(img.body)
      .resize(ICON_SIZE, ICON_SIZE, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
      .png()
      .toBuffer()
    return { body: new Uint8Array(body), type: 'image/png' }
  } catch (err) {
    // No sharp, or an image it cannot decode: the original bytes still make a favicon.
    console.error('[brand-icon] could not square the logo:', err)
    return img
  }
}

export async function defaultIcon(): Promise<IconImage> {
  const fallback = await readPublic(path.join(PUBLIC_DIR, DEFAULT_BRAND_ICON), 'image/png')
  if (!fallback) throw new Error(`Default brand icon missing: public${DEFAULT_BRAND_ICON}`)
  return fallback
}

/** Long cache only when the request names the current logo; anything else is re-checked soon. */
function cacheControl(requested: string | null, current: string) {
  return requested === current ? 'public, max-age=31536000, immutable' : 'public, max-age=300, s-maxage=300'
}

/** Shared by /api/brand-icon and /favicon.ico. */
export async function brandIconResponse(requestedVersion: string | null): Promise<NextResponse> {
  const { data } = await supabaseAdmin.from('store_settings').select('logo_url').eq('id', 1).maybeSingle()
  const logo = customBrandLogo(data?.logo_url)
  const saved = await loadLogo(logo, process.env.NEXT_PUBLIC_SUPABASE_URL)
  const img = saved ? await squareIcon(saved) : await defaultIcon()
  // A logo that failed to load must not be pinned for a year under its own version.
  const cache = saved || !logo ? cacheControl(requestedVersion, brandLogoVersion(logo)) : 'public, max-age=60'

  return new NextResponse(img.body as BodyInit, {
    headers: {
      'Content-Type': img.type,
      'Content-Length': String(img.body.byteLength),
      'Cache-Control': cache,
      'X-Content-Type-Options': 'nosniff',
      // An SVG icon must never run script if opened directly.
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox",
    },
  })
}
