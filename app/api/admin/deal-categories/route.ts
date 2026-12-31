import { NextRequest, NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { getUserPermissions, hasPermission } from '@/lib/get-user-permissions'
import { SLUG_RE, toSlug, validateImageUrl, validateName } from '@/lib/deal-catalog'
import { refreshHomepage } from '@/lib/homepage/server'

export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  const perms = await getUserPermissions()
  if (!perms || !hasPermission(perms, 'Deals')) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  const params = request.nextUrl.searchParams
  const sectionId = params.get('section_id')
  const activeOnly = params.get('active') === 'true'

  let query = supabaseAdmin
    .from('deal_categories')
    .select('*')
    .order('sort_order', { ascending: true })
  if (sectionId) query = query.eq('section_id', sectionId)
  if (activeOnly) query = query.eq('is_active', true)

  const { data, error } = await query
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json(data ?? [])
}

export async function POST(request: NextRequest) {
  const perms = await getUserPermissions()
  if (!perms || !hasPermission(perms, 'Deals')) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  const { section_id, name, slug, image_url, sort_order, is_active } = await request.json()

  if (typeof section_id !== 'string' || !section_id) {
    return NextResponse.json({ error: 'section_id is required' }, { status: 400 })
  }
  const nameError = validateName(name)
  if (nameError) return NextResponse.json({ error: nameError }, { status: 400 })
  const imageError = validateImageUrl(image_url)
  if (imageError) return NextResponse.json({ error: imageError }, { status: 400 })
  if (slug !== undefined && slug !== null && (typeof slug !== 'string' || !SLUG_RE.test(slug))) {
    return NextResponse.json({ error: 'slug must be lowercase words joined by hyphens' }, { status: 400 })
  }
  // The column is NOT NULL, so a create without a slug has to derive one.
  const resolvedSlug = slug?.trim() || toSlug(name)

  // Fail early with a clear message rather than a foreign-key error.
  const { data: section } = await supabaseAdmin
    .from('deal_sections')
    .select('id')
    .eq('id', section_id)
    .maybeSingle()
  if (!section) return NextResponse.json({ error: 'Section not found' }, { status: 404 })

  let nextSort = sort_order
  if (typeof nextSort !== 'number') {
    const { data: last } = await supabaseAdmin
      .from('deal_categories')
      .select('sort_order')
      .eq('section_id', section_id)
      .order('sort_order', { ascending: false })
      .limit(1)
      .maybeSingle()
    nextSort = (last?.sort_order ?? 0) + 1
  }

  const { data, error } = await supabaseAdmin
    .from('deal_categories')
    .insert({
      section_id,
      name: name.trim(),
      slug: resolvedSlug,
      image_url: image_url.trim(),
      sort_order: nextSort,
      is_active: is_active !== false,
    })
    .select()
    .single()

  if (error) {
    // (section_id, slug) is unique, so this is the per-section duplicate.
    if (error.code === '23505') {
      return NextResponse.json({ error: 'A category with that slug already exists in this section' }, { status: 409 })
    }
    return NextResponse.json({ error: error.message }, { status: 400 })
  }
  refreshHomepage()
  return NextResponse.json(data, { status: 201 })
}
