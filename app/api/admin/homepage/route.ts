import { NextRequest, NextResponse } from 'next/server'
import { requireDesignPage } from '@/lib/homepage/require-design-page'
import { checkHeroSize, parseHeroPath } from '@/lib/homepage/hero'
import { validateProductChoice } from '@/lib/homepage/products'
import { readHomepageMenu, readHomepageSettings, refreshHomepage, SITE_IMAGES } from '@/lib/homepage/server'
import { supabaseAdmin } from '@/lib/supabase-admin'

export const dynamic = 'force-dynamic'

/** The saved choices, and the menu to choose from. */
export async function GET() {
  const gate = await requireDesignPage()
  if ('response' in gate) return gate.response
  try {
    const [settings, menu] = await Promise.all([readHomepageSettings(), readHomepageMenu()])
    return NextResponse.json({ settings, ...menu })
  } catch (err) {
    console.error('[homepage] admin load failed:', err)
    return NextResponse.json({ error: 'The homepage settings could not be loaded. Please try again.' }, { status: 500 })
  }
}

/** Publishes either the hero picture (`hero_image`, null for the default) or the products row. */
export async function PATCH(request: NextRequest) {
  const gate = await requireDesignPage()
  if ('response' in gate) return gate.response

  const body = await request.json().catch(() => null)
  if (!body || typeof body !== 'object' || Array.isArray(body)) return NextResponse.json({ error: 'Invalid body' }, { status: 400 })

  let patch: object
  if ('hero_image' in body) {
    if (body.hero_image !== null) {
      // Only a picture that passed the upload checks can go live.
      const size = parseHeroPath(body.hero_image)
      const found = size && checkHeroSize(size).ok && (await supabaseAdmin.storage.from(SITE_IMAGES).exists(body.hero_image)).data
      if (!found) return NextResponse.json({ error: 'That picture was not found. Please upload it again.' }, { status: 400 })
    }
    patch = { hero_image: body.hero_image }
  } else {
    const choice = validateProductChoice(body)
    if (!choice.ok) return NextResponse.json({ error: choice.error }, { status: 400 })
    patch = choice.value
  }

  const { data, error } = await supabaseAdmin.from('homepage_settings')
    .update({ ...patch, updated_at: new Date().toISOString(), updated_by: gate.perms.email })
    .eq('id', 1).select('hero_image, products_mode, products, category_ids').single()
  if (error) {
    console.error('[homepage] save failed:', error.message)
    return NextResponse.json({ error: 'The homepage could not be saved. Please try again.' }, { status: 500 })
  }
  refreshHomepage()
  return NextResponse.json({ settings: data })
}
