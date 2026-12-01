import { supabaseAdmin } from '@/lib/supabase-admin'

/**
 * Reads `store_settings.maintenance_mode` for the gate.
 *
 * Two requirements pull in opposite directions:
 *  - Toggling in /admin/settings must take effect on the very next request, so a long
 *    cache is out of the question.
 *  - A page load fires many subresource requests at once, and the gate runs for each,
 *    so an uncached read would mean dozens of identical queries per page load.
 *
 * A short in-memory TTL satisfies both: one read serves the burst, and a toggle is
 * picked up within a couple of seconds. The process is per-instance, so this is a
 * traffic damper rather than a cache of record.
 */
const CACHE_MS = 1500

type Cached = { value: boolean; at: number }
let cached: Cached | null = null

/** Report a read failure once per outage, not once per request. */
let loggedFailure = false

export async function readMaintenanceState(now = Date.now()): Promise<boolean> {
  if (cached && now - cached.at < CACHE_MS) return cached.value

  const { data, error } = await supabaseAdmin
    .from('store_settings')
    .select('maintenance_mode')
    .eq('id', 1)
    .maybeSingle()

  if (error || !data) {
    // Fail open: a transient database problem must never take the whole shop down.
    if (!loggedFailure) {
      loggedFailure = true
      console.error('[maintenance] store_settings read failed — failing open:', error?.message ?? 'no row')
    }
    cached = { value: false, at: now }
    return false
  }

  loggedFailure = false
  cached = { value: data.maintenance_mode === true, at: now }
  return cached.value
}

/** Test hook: forget the cached value. Also called by the admin settings save so a
 *  Maintenance Mode toggle takes effect on the very next request instead of waiting
 *  out CACHE_MS. */
export function resetMaintenanceCache() {
  cached = null
  loggedFailure = false
}
