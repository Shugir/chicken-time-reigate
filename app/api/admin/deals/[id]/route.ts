import { NextRequest, NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { getUserPermissions, hasPermission } from '@/lib/get-user-permissions'
import { SLUG_RE } from '@/lib/deal-catalog'
import { cataloguePriceFor, validateConfig } from '../route'
import { refreshHomepage } from '@/lib/homepage/server'

export const dynamic = 'force-dynamic'

export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const userPerms = await getUserPermissions()
  if (!userPerms || !hasPermission(userPerms, 'Deals')) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }
  const { id } = await params
  const { data, error } = await supabaseAdmin
    .from('deals')
    // The catalogue trio (section, category, description) and sort order drive the
    // editor's dropdowns, so they must come back or editing a filed deal looks blank.
    .select('id, type, name, config, is_active, custom_label, available_from, available_until, image_url, section_id, category_id, description, sort_order')
    .eq('id', id)
    .maybeSingle()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  if (!data) return NextResponse.json({ error: 'Deal not found' }, { status: 404 })
  return NextResponse.json(data)
}

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const userPerms = await getUserPermissions()
  if (!userPerms || !hasPermission(userPerms, 'Deals')) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }
  const { id } = await params
  const body = await request.json()

  // Fetch the current deal to get its type for config validation
  const { data: currentDeal, error: fetchError } = await supabaseAdmin
    .from('deals')
    .select('type')
    .eq('id', id)
    .single()

  if (fetchError) return NextResponse.json({ error: fetchError.message }, { status: 500 })
  if (!currentDeal) return NextResponse.json({ error: 'Deal not found' }, { status: 404 })

  const update: Record<string, unknown> = {}
  if (typeof body.name === 'string') update.name = body.name.trim()
  if (typeof body.is_active === 'boolean') update.is_active = body.is_active
  if (body.config !== undefined) {
    const configError = validateConfig(currentDeal.type, body.config)
    if (configError) {
      return NextResponse.json({ error: configError }, { status: 400 })
    }
    update.config = body.config
    // Mirror config.price so the card and the cart can never disagree.
    update.price = cataloguePriceFor(currentDeal.type, body.config)
  }
  if (body.custom_label !== undefined) update.custom_label = body.custom_label?.trim() || null
  if (body.available_from !== undefined) update.available_from = body.available_from || null
  if (body.available_until !== undefined) update.available_until = body.available_until || null
  if (body.image_url !== undefined) update.image_url = body.image_url || null
  if (body.description !== undefined) update.description = body.description?.trim() || null
  if (body.sort_order !== undefined) {
    if (typeof body.sort_order !== 'number') {
      return NextResponse.json({ error: 'sort_order must be a number' }, { status: 400 })
    }
    update.sort_order = body.sort_order
  }
  if (body.slug !== undefined && body.slug !== null) {
    if (typeof body.slug !== 'string' || !SLUG_RE.test(body.slug)) {
      return NextResponse.json({ error: 'slug must be lowercase words joined by hyphens' }, { status: 400 })
    }
    update.slug = body.slug
  }

  // Re-filing a deal: moving it to another category carries its section with it.
  if (body.category_id !== undefined && body.category_id !== null) {
    const { data: category } = await supabaseAdmin
      .from('deal_categories')
      .select('id, section_id')
      .eq('id', body.category_id)
      .maybeSingle()
    if (!category) return NextResponse.json({ error: 'Category not found' }, { status: 404 })
    if (body.section_id && body.section_id !== category.section_id) {
      return NextResponse.json({ error: 'The category does not belong to that section' }, { status: 400 })
    }
    update.category_id = body.category_id
    update.section_id = category.section_id
  }

  update.updated_at = new Date().toISOString()

  const { data, error } = await supabaseAdmin
    .from('deals')
    .update(update)
    .eq('id', id)
    .select()
    .single()

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  refreshHomepage()
  return NextResponse.json(data)
}

export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const userPerms = await getUserPermissions()
  if (!userPerms || !hasPermission(userPerms, 'Deals')) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }
  const { id } = await params
  const { error } = await supabaseAdmin.from('deals').delete().eq('id', id)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  refreshHomepage()
  return NextResponse.json({ success: true })
}
