import { supabaseAdmin } from '@/lib/supabase-admin'

export const ORDERING_SUSPENDED_MESSAGE = 'We cannot take this order online. Please call the shop.'

/** Whether staff have suspended this account, or the account that owns this email. */
export async function isOrderingSuspended(userId: string | null, email: unknown): Promise<boolean> {
  const { data, error } = await supabaseAdmin.rpc('ordering_suspended', {
    p_user_id: userId, p_email: typeof email === 'string' ? email : null,
  })
  // A failed check lets the order through: a fault here must not close the shop to everyone.
  if (error) console.error('Suspension check failed, order allowed', error)
  return data === true
}
