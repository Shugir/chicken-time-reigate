import { NextRequest, NextResponse } from 'next/server'
import { revalidatePath, revalidateTag } from 'next/cache'
import { VAT_NUMBER_MAX, cleanVatNumber } from '@/lib/vat'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { getUserPermissions, hasPermission } from '@/lib/get-user-permissions'
import { validateMaintenanceFields } from '@/lib/maintenance/settings'
import { resetMaintenanceCache } from '@/lib/maintenance/state'
import { isOrderMode } from '@/lib/order-mode'
import { validateBusinessHours } from '@/lib/store-status'

// Deliberately public: the site header and sign-in page read opening hours and
// the open/closed flag before anyone has signed in.
export async function GET() {
  const { data, error } = await supabaseAdmin
    .from('store_settings')
    .select('*')
    .eq('id', 1)
    .single()

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json(data)
}

// Every column app/admin/settings/page.tsx saves. Anything else (id, future columns)
// can't be written through this route. `*` covers maintenance_mode and friends.
const EDITABLE = new Set([
  'order_mode', 'is_accepting_orders', 'is_open', 'prep_time_minutes',
  'contact_email', 'contact_phone', 'store_address',
  'email_sender_name', 'email_sender_address',
  'business_hours', 'holidays', 'logo_url',
  'show_vat', 'vat_rate', 'vat_number',
  'maintenance_mode', 'maintenance_message', 'maintenance_eta',
])

export async function PATCH(request: NextRequest) {
  const perms = await getUserPermissions()
  if (!perms || !hasPermission(perms, 'StoreSettings')) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  const body = await request.json().catch(() => null)
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return NextResponse.json({ error: 'Invalid body' }, { status: 400 })
  }
  const keys = Object.keys(body)
  if (keys.length === 0) return NextResponse.json({ error: 'Nothing to save' }, { status: 400 })
  const unknown = keys.find((k) => !EDITABLE.has(k))
  if (unknown) return NextResponse.json({ error: `Unknown setting: ${unknown}` }, { status: 400 })

  const badShowVat = 'show_vat' in body && typeof body.show_vat !== 'boolean'
  const badVatRate = 'vat_rate' in body &&
    !(typeof body.vat_rate === 'number' && Number.isFinite(body.vat_rate) && body.vat_rate >= 0 && body.vat_rate <= 100)
  if (badShowVat || badVatRate) {
    return NextResponse.json({ error: 'Invalid VAT setting' }, { status: 400 })
  }
  if ('vat_number' in body) {
    if (body.vat_number !== null && typeof body.vat_number !== 'string') {
      return NextResponse.json({ error: 'Invalid VAT number' }, { status: 400 })
    }
    const cleaned = typeof body.vat_number === 'string' ? cleanVatNumber(body.vat_number) : ''
    if (cleaned.length > VAT_NUMBER_MAX) {
      return NextResponse.json({ error: `VAT number must be ${VAT_NUMBER_MAX} characters or fewer` }, { status: 400 })
    }
    body.vat_number = cleaned || null
  }

  if ('order_mode' in body) {
    if (!isOrderMode(body.order_mode)) return NextResponse.json({ error: 'Invalid order mode' }, { status: 400 })
    // The older on/off flag always follows the mode.
    body.is_accepting_orders = body.order_mode !== 'disabled'
  }

  if ('business_hours' in body) {
    const hoursError = validateBusinessHours(body.business_hours)
    if (hoursError) return NextResponse.json({ error: hoursError }, { status: 400 })
  }

  // Reject the whole patch if any maintenance field is bad, then save the trimmed value.
  const maintenance = validateMaintenanceFields(body)
  if (!maintenance.ok) {
    return NextResponse.json({ error: maintenance.error }, { status: 400 })
  }
  const patch = { ...body, ...maintenance.patch }

  const { data, error } = await supabaseAdmin
    .from('store_settings')
    .update(patch)
    .eq('id', 1)
    .select()
    .single()

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  // The proxy caches maintenance_mode for a couple of seconds to absorb page-load bursts.
  // Flushing it here means a toggle in /admin/settings takes effect on the very next
  // request rather than waiting out the TTL. Cheap and harmless for other edits, so it
  // is not gated on which columns the patch touched.
  resetMaintenanceCache()

  // The root layout caches store basics (logo, hours, address) under this tag for its
  // metadata, favicon link and Restaurant schema. Expire it now, not stale-while-revalidate,
  // so a new logo is on the very next page load. A failed revalidation never fails the save.
  try {
    revalidateTag('marketing-settings', { expire: 0 })
    revalidatePath('/', 'layout')
  } catch (err) {
    console.error('[store-settings] revalidation failed:', err)
  }

  return NextResponse.json(data)
}
