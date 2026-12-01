import { supabaseAdmin } from '@/lib/supabase-admin'

/**
 * Is this signed-in email a member of staff?
 *
 * Mirrors `getUserPermissions`, the repo's canonical check: a row in
 * `staff_permissions` with role `owner` or `staff`. Customers are signed-in users with no
 * staff row, so absence denies — and every permission is granted to every role here,
 * because the maintenance bypass is staff-wide, not tied to one console.
 *
 * Runs in proxy.ts (Node runtime), so it talks to Supabase directly rather than through
 * the cached `getUserPermissions` helper, which reads request cookies via next/headers.
 */
export async function getStaffUser(email: string | undefined | null): Promise<boolean> {
  if (!email) return false

  const { data, error } = await supabaseAdmin
    .from('staff_permissions')
    .select('role')
    .eq('email', email)
    .maybeSingle()

  // A failed lookup must not lock staff out of their own site: deny the bypass, but the
  // caller decides what that means. Callers treat this as "not staff".
  if (error) return false
  return data != null
}
