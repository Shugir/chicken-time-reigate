import { supabaseAdmin } from '@/lib/supabase-admin'

/** Records a customer's choice about marketing email. Throws if it could not be saved. */
export async function setMarketingOptIn(userId: string, optIn: boolean, source: 'account' | 'unsubscribe_link'): Promise<void> {
  const { error } = await supabaseAdmin.rpc('set_marketing_opt_in', { p_user_id: userId, p_opt_in: optIn, p_source: source })
  if (error) throw error
}
