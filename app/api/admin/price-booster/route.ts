import { NextRequest, NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { getUserPermissions, hasPermission } from '@/lib/get-user-permissions'
import { BOOSTER_MODES, MODE_LABELS, rowToBooster, validateBoosterInput, type BoosterMode } from '@/lib/pricing/price-booster'
import { syncGoogleMenuAfterSave } from '@/lib/seo/google-food-menu-server'
import { refreshHomepage } from '@/lib/homepage/server'

export const dynamic = 'force-dynamic'

async function authorise() {
  const perms = await getUserPermissions()
  return perms && hasPermission(perms, 'PriceBooster') ? perms : null
}

const ITEM_FIELDS = 'id, name, category, price, is_available, add_ons, extras, spicy_levels, extra_ingredients, drinks_regular, drinks_large, dips, sides, fries_regular, fries_large, other_extras'

/** All four modes, plus the BASE menu rows the page previews against. */
export async function GET() {
  if (!(await authorise())) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  const [boosters, items] = await Promise.all([
    supabaseAdmin.from('price_boosters').select('*'),
    supabaseAdmin.from('menu_items').select(ITEM_FIELDS).order('category').order('name'),
  ])
  const failed = boosters.error || items.error
  if (failed) return NextResponse.json({ error: failed.message }, { status: 500 })

  return NextResponse.json({ boosters: (boosters.data ?? []).map(rowToBooster), items: items.data ?? [] })
}

/** Saves one mode. Enabling it while another mode is on is refused (409). */
export async function PUT(request: NextRequest) {
  const perms = await authorise()
  if (!perms) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  const body = await request.json().catch(() => null)
  const mode = (body as { mode?: unknown } | null)?.mode
  if (!BOOSTER_MODES.includes(mode as BoosterMode)) return NextResponse.json({ error: 'Unknown booster mode' }, { status: 400 })

  const parsed = validateBoosterInput(mode as BoosterMode, body)
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 })

  if (parsed.value.enabled) {
    const { data: active, error } = await supabaseAdmin.from('price_boosters').select('mode').eq('enabled', true).neq('mode', mode)
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    if (active && active.length > 0) {
      const other = MODE_LABELS[active[0].mode as BoosterMode] ?? active[0].mode
      return NextResponse.json({ error: `Turn off '${other}' Price Booster first to use this mode.`, active: active[0].mode }, { status: 409 })
    }
  }

  const { data, error } = await supabaseAdmin
    .from('price_boosters')
    .update({ ...parsed.value, updated_at: new Date().toISOString(), updated_by: perms.email })
    .eq('mode', mode)
    .select('*')
    .maybeSingle()

  // The unique partial index is the backstop when two managers enable at once.
  if (error?.code === '23505') {
    return NextResponse.json({ error: 'Another Price Booster was just turned on. Refresh and turn it off first.' }, { status: 409 })
  }
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  if (!data) return NextResponse.json({ error: 'Booster not found. Has the migration been applied?' }, { status: 404 })

  syncGoogleMenuAfterSave()
  refreshHomepage()
  return NextResponse.json({ booster: rowToBooster(data) })
}
