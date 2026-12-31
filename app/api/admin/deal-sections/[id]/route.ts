import { NextRequest, NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { getUserPermissions, hasPermission } from '@/lib/get-user-permissions'
import { SLUG_RE, sectionChildCounts, validateImageUrl, validateName } from '@/lib/deal-catalog'
import { refreshHomepage } from '@/lib/homepage/server'

export const dynamic = 'force-dynamic'

type Params = { params: Promise<{ id: string }> }

export async function GET(_request: NextRequest, { params }: Params) {
  const perms = await getUserPermissions()
  if (!perms || !hasPermission(perms, 'Deals')) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }
  const { id } = await params
  const { data, error } = await supabaseAdmin.from('deal_sections').select('*').eq('id', id).maybeSingle()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  if (!data) return NextResponse.json({ error: 'Section not found' }, { status: 404 })
  return NextResponse.json(data)
}

export async function PATCH(request: NextRequest, { params }: Params) {
  const perms = await getUserPermissions()
  if (!perms || !hasPermission(perms, 'Deals')) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }
  const { id } = await params
  const body = await request.json()

  const update: Record<string, unknown> = {}

  if (body.name !== undefined) {
    const err = validateName(body.name)
    if (err) return NextResponse.json({ error: err }, { status: 400 })
    update.name = body.name.trim()
  }
  if (body.slug !== undefined) {
    if (typeof body.slug !== 'string' || !SLUG_RE.test(body.slug)) {
      return NextResponse.json({ error: 'slug must be lowercase words joined by hyphens' }, { status: 400 })
    }
    update.slug = body.slug
  }
  if (body.image_url !== undefined) {
    const err = validateImageUrl(body.image_url)
    if (err) return NextResponse.json({ error: err }, { status: 400 })
    update.image_url = body.image_url.trim()
  }
  if (body.sort_order !== undefined) {
    if (typeof body.sort_order !== 'number') {
      return NextResponse.json({ error: 'sort_order must be a number' }, { status: 400 })
    }
    update.sort_order = body.sort_order
  }
  if (body.is_active !== undefined) {
    if (typeof body.is_active !== 'boolean') {
      return NextResponse.json({ error: 'is_active must be a boolean' }, { status: 400 })
    }
    update.is_active = body.is_active
  }

  if (Object.keys(update).length === 0) {
    return NextResponse.json({ error: 'Nothing to update' }, { status: 400 })
  }
  update.updated_at = new Date().toISOString()

  const { data, error } = await supabaseAdmin
    .from('deal_sections')
    .update(update)
    .eq('id', id)
    .select()
    .maybeSingle()

  if (error) {
    if (error.code === '23505') {
      return NextResponse.json({ error: 'A section with that slug already exists' }, { status: 409 })
    }
    return NextResponse.json({ error: error.message }, { status: 400 })
  }
  if (!data) return NextResponse.json({ error: 'Section not found' }, { status: 404 })
  refreshHomepage()
  return NextResponse.json(data)
}

/**
 * Deleting a section removes every category and deal under it, so the caller has
 * to say so: without ?cascade=true the route refuses and reports the counts it
 * would take with it.
 */
export async function DELETE(request: NextRequest, { params }: Params) {
  const perms = await getUserPermissions()
  if (!perms || !hasPermission(perms, 'Deals')) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }
  const { id } = await params
  const cascade = request.nextUrl.searchParams.get('cascade') === 'true'

  const counts = await sectionChildCounts(id)
  if (counts.categories > 0 && !cascade) {
    return NextResponse.json(
      {
        error: `This section has ${counts.categories} categor${counts.categories === 1 ? 'y' : 'ies'} and ${counts.deals} deal${counts.deals === 1 ? '' : 's'}. Reassign them, or confirm the cascade delete.`,
        cascadable: true,
        ...counts,
      },
      { status: 409 },
    )
  }

  // Children first: the foreign keys are ON DELETE RESTRICT, so a bare delete
  // would fail rather than orphan anything.
  if (cascade) {
    const { error: dealsError } = await supabaseAdmin.from('deals').delete().eq('section_id', id)
    if (dealsError) return NextResponse.json({ error: dealsError.message }, { status: 500 })
    const { error: catsError } = await supabaseAdmin.from('deal_categories').delete().eq('section_id', id)
    if (catsError) return NextResponse.json({ error: catsError.message }, { status: 500 })
  }

  const { error } = await supabaseAdmin.from('deal_sections').delete().eq('id', id)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  refreshHomepage()
  return NextResponse.json({ success: true, ...counts })
}
