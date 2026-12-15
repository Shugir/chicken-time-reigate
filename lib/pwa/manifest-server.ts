/**
 * Serves one app's web manifest with the live logo version in every icon URL, so a
 * logo change in Store Settings reaches all four installed apps.
 */
import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { SITE_NAME } from '@/lib/seo/page-seo'
import { buildManifest, type PwaAppKey } from './apps'

/** The saved logo URL, or null (unset or unreadable: icons fall back to the default). */
export async function readStoreLogo(): Promise<string | null> {
  try {
    const { data } = await supabaseAdmin.from('store_settings').select('logo_url').eq('id', 1).maybeSingle()
    return data?.logo_url?.trim() || null
  } catch (err) {
    console.error('[manifest] store_settings read failed:', err)
    return null
  }
}

export async function manifestResponse(app: PwaAppKey): Promise<NextResponse> {
  // store_settings has no store-name column; the brand name is the site constant.
  const manifest = buildManifest(app, await readStoreLogo(), SITE_NAME)
  return NextResponse.json(manifest, {
    headers: {
      'Content-Type': 'application/manifest+json; charset=utf-8',
      'Cache-Control': 'public, max-age=300, s-maxage=300',
    },
  })
}
