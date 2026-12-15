import { NextRequest, NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { brandLogoVersion, customBrandLogo, DEFAULT_BRAND_ICON, isFetchableLogoUrl } from '@/lib/brand-logo'

// Public: browsers fetch the favicon without a session. Reads only the saved logo.
export const dynamic = 'force-dynamic'

const MAX_BYTES = 2 * 1024 * 1024
const TIMEOUT_MS = 5000
const ALLOWED_TYPES = /^image\/(png|jpeg|webp|gif|x-icon|vnd\.microsoft\.icon|svg\+xml)$/

/** Long cache only when the request names the current logo; a stale ?v= is re-checked soon. */
function cacheControl(requested: string | null, current: string) {
  return requested === current
    ? 'public, max-age=31536000, immutable'
    : 'public, max-age=300, s-maxage=300'
}

function fallback(request: NextRequest, cache: string) {
  const res = NextResponse.redirect(new URL(DEFAULT_BRAND_ICON, request.url), 307)
  res.headers.set('Cache-Control', cache)
  return res
}

export async function GET(request: NextRequest) {
  const { data } = await supabaseAdmin.from('store_settings').select('logo_url').eq('id', 1).maybeSingle()
  const logo = customBrandLogo(data?.logo_url)
  const version = brandLogoVersion(logo)
  const cache = cacheControl(request.nextUrl.searchParams.get('v'), version)

  if (!logo || !isFetchableLogoUrl(logo, process.env.NEXT_PUBLIC_SUPABASE_URL)) return fallback(request, cache)

  try {
    const upstream = await fetch(logo, { redirect: 'error', signal: AbortSignal.timeout(TIMEOUT_MS), cache: 'no-store' })
    const type = upstream.headers.get('content-type')?.split(';')[0].trim().toLowerCase() ?? ''
    if (!upstream.ok || !ALLOWED_TYPES.test(type)) return fallback(request, 'public, max-age=60')
    const body = await upstream.arrayBuffer()
    if (body.byteLength === 0 || body.byteLength > MAX_BYTES) return fallback(request, 'public, max-age=60')
    return new NextResponse(body, {
      headers: {
        'Content-Type': type,
        'Cache-Control': cache,
        'X-Content-Type-Options': 'nosniff',
        // An SVG favicon must never run script if opened directly.
        'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox",
      },
    })
  } catch (err) {
    console.error('[brand-icon] logo fetch failed:', err)
    return fallback(request, 'public, max-age=60')
  }
}
