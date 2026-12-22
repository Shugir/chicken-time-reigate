// Sends a batch's voucher emails a few at a time. The browser calls again until nothing is
// left, so no request runs long and a closed tab only pauses the batch: "Resume" carries on.
//
// Nobody is emailed twice: the log has one row per customer per batch, a row is taken under
// a lock before it is sent, and the mail provider is given that row's id as an idempotency
// key in case its first answer never reached us.

import { supabaseAdmin } from '@/lib/supabase-admin'
import { sendVoucherEmail } from '@/lib/email'

const CHUNK = 20
/** Under two a second, inside the mail provider's limit with room for order emails. */
const GAP_MS = 600

export interface DispatchResult {
  /** Rows handled by this call. Zero means the pass is finished. */
  taken: number
  sent: number
  failed: number
  /** No mail key is set here: the emails went to the server log and stay unsent. */
  dryRun: boolean
}

interface LogRow { id: string; user_id: string; recipient_email: string; first_attempt_at: string; last_attempt_at: string }
interface VoucherRow {
  code: string
  assigned_user_id: string
  expires_at: string
  voucher_campaigns: { customer_title: string; customer_subtitle: string | null; min_order_pence: number }
}

export async function dispatchBatchEmails(batchId: string, runStartedAt: string, gapMs = GAP_MS): Promise<DispatchResult> {
  const result: DispatchResult = { taken: 0, sent: 0, failed: 0, dryRun: false }
  const claim = await supabaseAdmin.rpc('claim_voucher_emails', { p_batch_id: batchId, p_run: runStartedAt, p_limit: CHUNK })
  if (claim.error) throw claim.error
  const logs = (claim.data ?? []) as LogRow[]
  if (logs.length === 0) return result

  const userIds = logs.map((l) => l.user_id)
  const [vouchers, customers] = await Promise.all([
    supabaseAdmin.from('vouchers')
      .select('code, assigned_user_id, expires_at, voucher_campaigns(customer_title, customer_subtitle, min_order_pence)')
      .eq('batch_id', batchId).in('assigned_user_id', userIds),
    supabaseAdmin.rpc('voucher_find_customers', { p_ids: userIds }),
  ])

  const settle = async (log: LogRow, patch: Record<string, unknown>) => {
    const { error } = await supabaseAdmin.from('voucher_email_logs').update(patch).eq('id', log.id).eq('status', 'sending')
    // Left as 'sending', which a retry treats as possibly delivered.
    if (error) console.error('Voucher email log not updated', log.id, error)
  }
  // This attempt certainly sent nothing, so the row is free to try again at any time. Unless
  // an earlier attempt may have: then it keeps its 'sending' state and its original deadline.
  const release = async (log: LogRow, status: 'queued' | 'failed') => {
    if (log.first_attempt_at === log.last_attempt_at) await settle(log, { status, first_attempt_at: null })
  }
  if (vouchers.error || customers.error) {
    for (const log of logs) await release(log, 'queued')
    throw vouchers.error ?? customers.error
  }
  const voucherOf = new Map((vouchers.data as unknown as VoucherRow[]).map((v) => [v.assigned_user_id, v]))
  const nameOf = new Map((customers.data as { user_id: string; full_name: string | null }[]).map((c) => [c.user_id, c.full_name]))

  for (const [i, log] of logs.entries()) {
    if (i > 0 && !result.dryRun) await new Promise((resolve) => setTimeout(resolve, gapMs))
    result.taken++
    const voucher = voucherOf.get(log.user_id)
    if (!voucher) {
      await release(log, 'failed')
      result.failed++
      continue
    }
    const campaign = voucher.voucher_campaigns
    const outcome = await sendVoucherEmail(log.recipient_email, {
      userId: log.user_id, name: nameOf.get(log.user_id) ?? null, code: voucher.code, title: campaign.customer_title,
      subtitle: campaign.customer_subtitle, minOrderPence: campaign.min_order_pence, expiresAt: voucher.expires_at,
    }, `voucher-email/${log.id}`)

    if (outcome.ok) {
      await settle(log, { status: 'sent', sent_at: new Date().toISOString(), provider_message_id: outcome.id })
      result.sent++
    } else if (outcome.dryRun) {
      await release(log, 'queued')
      result.dryRun = true
    } else if (!outcome.uncertain) {
      await release(log, 'failed')
      result.failed++
    }
  }
  return result
}
