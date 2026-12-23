// The welcome voucher for a new account. Called when a new customer's session first shows
// up, whichever way they signed up, and again on later visits until it has all worked. It
// is never part of creating the account, so nothing here can make a sign-up fail.

import type { User } from '@supabase/supabase-js'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { sendWelcomeVoucherEmail } from '@/lib/email'
import { generateVoucherCode } from './code'

export const SIGNUP_VOUCHER_DAYS = 30
/** Leaves time to confirm the email address, without rewarding long-standing customers. */
const NEW_ACCOUNT_MS = 7 * 24 * 60 * 60 * 1000

type NewUser = Pick<User, 'id' | 'email' | 'created_at' | 'user_metadata'>
const UNIQUE_VIOLATION = '23505'

const isNewAccount = (user: NewUser) => Date.now() - Date.parse(user.created_at) < NEW_ACCOUNT_MS

/**
 * Gives a new account its one code from the live signup campaign. The voucher takes the
 * account's own id as its primary key, so parallel calls can never issue two. Returns
 * whether the account has a welcome voucher. Never throws.
 */
export async function ensureSignupVoucher(user: NewUser): Promise<boolean> {
  if (!isNewAccount(user)) return false
  try {
    const existing = await supabaseAdmin.from('vouchers').select('id').eq('id', user.id).maybeSingle()
    if (existing.error) throw existing.error
    if (existing.data) return true

    const { data: campaign, error } = await supabaseAdmin
      .from('voucher_campaigns')
      .select('id, name, default_max_uses, created_at')
      .eq('is_signup_offer', true)
      .eq('is_active', true)
      .maybeSingle()
    if (error) throw error
    // An account older than the campaign is not one of its sign-ups.
    if (!campaign || Date.parse(user.created_at) < Date.parse(campaign.created_at)) return false

    // Given one before, and an owner has deleted it since: do not hand out another.
    const before = await supabaseAdmin.from('voucher_email_logs').select('id').eq('batch_id', campaign.id).eq('user_id', user.id).maybeSingle()
    if (before.error) throw before.error
    if (before.data) return false

    // One batch per campaign, sharing its id for the same reason. If it was archived while the
    // campaign was not the welcome offer, it is back in use now.
    const batch = await supabaseAdmin.from('voucher_batches').upsert(
      { id: campaign.id, batch_name: `Signup: ${campaign.name}`, issuance_mode: 'signup_auto', campaign_id: campaign.id, deleted_at: null },
      { onConflict: 'id' },
    )
    if (batch.error) throw batch.error

    for (let attempt = 0; attempt < 3; attempt++) {
      const { error: insertError } = await supabaseAdmin.from('vouchers').insert({
        id: user.id, code: generateVoucherCode(), batch_id: campaign.id, campaign_id: campaign.id,
        assigned_user_id: user.id, max_uses: campaign.default_max_uses,
        expires_at: new Date(Date.now() + SIGNUP_VOUCHER_DAYS * 86_400_000).toISOString(),
      })
      if (!insertError) {
        const { count } = await supabaseAdmin.from('vouchers').select('id', { count: 'exact', head: true }).eq('batch_id', campaign.id)
        if (count) await supabaseAdmin.from('voucher_batches').update({ total_codes: count }).eq('id', campaign.id)
        return true
      }
      if (insertError.code !== UNIQUE_VIOLATION) throw insertError
      // Either a parallel call got here first, or the code itself was taken: try another.
      const { data: raced } = await supabaseAdmin.from('vouchers').select('id').eq('id', user.id).maybeSingle()
      if (raced) return true
    }
    throw new Error('No free voucher code after 3 tries')
  } catch (err) {
    console.error('Signup voucher failed', user.id, err)
    return false
  }
}

/** Emails the welcome voucher once. A failed send is retried on a later visit. Never throws. */
export async function emailSignupVoucher(user: NewUser): Promise<void> {
  if (!user.email || !isNewAccount(user)) return
  try {
    const { data, error } = await supabaseAdmin
      .from('vouchers')
      .select('code, batch_id, expires_at, voucher_campaigns(customer_title, customer_subtitle, min_order_pence)')
      .eq('id', user.id)
      .eq('status', 'active')
      .maybeSingle()
    if (error) throw error
    const voucher = data as unknown as {
      code: string; batch_id: string; expires_at: string
      voucher_campaigns: { customer_title: string; customer_subtitle: string | null; min_order_pence: number }
    } | null
    if (!voucher) return

    // The log row is unique per batch and customer: whoever writes it is the one who sends.
    const mine = (query: ReturnType<ReturnType<typeof supabaseAdmin.from>['update']>) =>
      query.eq('batch_id', voucher.batch_id).eq('user_id', user.id)
    const claim = await supabaseAdmin.from('voucher_email_logs')
      .insert({ batch_id: voucher.batch_id, user_id: user.id, recipient_email: user.email })
    if (claim.error) {
      if (claim.error.code !== UNIQUE_VIOLATION) throw claim.error
      const retry = await mine(supabaseAdmin.from('voucher_email_logs').update({ status: 'queued' }))
        .eq('status', 'failed').select('id')
      if (retry.error) throw retry.error
      if (!retry.data?.length) return
    }

    const fullName = user.user_metadata?.full_name
    const sent = await sendWelcomeVoucherEmail(user.email, {
      userId: user.id, name: typeof fullName === 'string' ? fullName : null, code: voucher.code,
      title: voucher.voucher_campaigns.customer_title, subtitle: voucher.voucher_campaigns.customer_subtitle,
      minOrderPence: voucher.voucher_campaigns.min_order_pence, expiresAt: voucher.expires_at,
    })
    const logged = await mine(supabaseAdmin.from('voucher_email_logs').update(sent.ok
      ? { status: 'sent', sent_at: new Date().toISOString(), provider_message_id: sent.id }
      : { status: 'failed' }))
    if (logged.error) throw logged.error
  } catch (err) {
    console.error('Welcome voucher email failed', user.id, err)
  }
}
