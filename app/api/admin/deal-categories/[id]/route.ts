import { NextRequest, NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { getUserPermissions, hasPermission } from '@/lib/get-user-permissions'
import { SLUG_RE, categoryChildCounts, validateImageUrl, validateName } from '@/lib/deal-catalog'
import { refreshHomepage } from '@/lib/homepage/server'

export const dynamic = 'force-dynamic'

type Params = { params: Promise<{ id: string }> }

export async function GET(_request: NextRequest, { params }: Params) {
  const perms = await getUserPermissions()
  if (!perms || !hasPermission(perms, 'Deals')) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }
  const { id } = await params
  const { data, error } = await supabaseAdmin.from('deal_categories').select('*').eq('id', id).maybeSingle()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  if (!data) return NextResponse.json({ error: 'Category not found' }, { status: 404 })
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
  if (body.section_id !== undefined) {
    if (typeof body.section_id !== 'string' || !body.section_id) {
      return NextResponse.json({ error: 'section_id must be a section id' }, { status: 400 })
    }
    const { data: section } = await supabaseAdmin
      .from('deal_sections')
      .select('id')
      .eq('id', body.section_id)
      .maybeSingle()
    if (!section) return NextResponse.json({ error: 'Section not found' }, { status: 404 })
    // A move re-files its child deals in the same statement (trigger), so no
    // deal is ever left pointing at the previous section.
    update.section_id = body.section_id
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
    .from('deal_categories')
    .update(update)
    .eq('id', id)
    .select()
    .maybeSingle()

  if (error) {
    if (error.code === '23505') {
      return NextResponse.json({ error: 'A category with that slug already exists in this section' }, { status: 409 })
    }
    return NextResponse.json({ error: error.message }, { status: 400 })
  }
  if (!data) return NextResponse.json({ error: 'Category not found' }, { status: 404 })
  refreshHomepage()
  return NextResponse.json(data)
}

/** Deleting a category removes its deals too, so it needs ?cascade=true. */
export async function DELETE(request: NextRequest, { params }: Params) {
  const perms = await getUserPermissions()
  if (!perms || !hasPermission(perms, 'Deals')) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }
  const { id } = await params
  const cascade = request.nextUrl.searchParams.get('cascade') === 'true'

  const counts = await categoryChildCounts(id)
  if (counts.deals > 0 && !cascade) {
    return NextResponse.json(
      {
        error: `This category has ${counts.deals} deal${counts.deals === 1 ? '' : 's'}. Move them to another category, or confirm the cascade delete.`,
        cascadable: true,
        ...counts,
      },
      { status: 409 },
    )
  }

  if (cascade) {
    const { error: dealsError } = await supabaseAdmin.from('deals').delete().eq('category_id', id)
    if (dealsError) return NextResponse.json({ error: dealsError.message }, { status: 500 })
  }

  const { error } = await supabaseAdmin.from('deal_categories').delete().eq('id', id)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  refreshHomepage()
  return NextResponse.json({ success: true, ...counts })
}
