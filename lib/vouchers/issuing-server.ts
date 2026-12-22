import { supabaseAdmin } from '@/lib/supabase-admin'
import { generateVoucherCode } from './code'
import { validityWindow, type BatchSummary, type IssueRequest, type Segment } from './issuing'

/** Who the segment means right now, and how many of them agreed to marketing email. */
export async function countSegment(segment: Segment): Promise<{ customers: number; emailable: number }> {
  const { data, error } = await supabaseAdmin.rpc('voucher_segment_counts', { p_segment: segment }).single()
  if (error) throw error
  return data as { customers: number; emailable: number }
}

/** Which of these customers agreed to marketing email. */
export async function whoOptedIn(userIds: string[]): Promise<Set<string>> {
  const { data, error } = await supabaseAdmin
    .from('customer_marketing_preferences').select('user_id').in('user_id', userIds)
    .eq('marketing_email_opt_in', true).is('marketing_unsubscribed_at', null)
  if (error) throw error
  return new Set((data ?? []).map((row) => row.user_id as string))
}

export async function loadBatches(id?: string): Promise<BatchSummary[]> {
  const { data, error } = await supabaseAdmin.rpc('voucher_batch_summaries', { p_batch_id: id ?? null })
  if (error) throw error
  return (data ?? []) as BatchSummary[]
}

function freshCodes(count: number): string[] {
  const codes = new Set<string>()
  while (codes.size < count) codes.add(generateVoucherCode())
  return [...codes]
}

const MODES = { customer: 'single_customer', segment: 'bulk_segment', print: 'anonymous_print' } as const
const REFUSALS: Record<string, { status: number; error: string }> = {
  VA002: { status: 422, error: 'There is nobody to issue to.' },
  VA005: { status: 422, error: 'Nobody here has opted in to voucher emails. Add the vouchers to their wallets without an email instead.' },
  VA004: { status: 409, error: 'That campaign is switched off or no longer exists.' },
}

/** Issues the batch in one database transaction. Throws only on a database fault. */
export async function issueBatch(
  request: IssueRequest, adminId: string | null,
): Promise<{ ok: true; batchId: string } | { ok: false; status: number; error: string }> {
  const { target } = request
  const window = validityWindow(request.validFrom, request.validUntil)
  let lastError: unknown
  for (let attempt = 0; attempt < 3; attempt++) {
    const people = target.type === 'segment' ? (await countSegment(target.segment)).customers : target.type === 'print' ? target.quantity : 1
    const { error } = await supabaseAdmin.rpc('issue_voucher_batch', {
      p_id: request.id, p_name: request.name, p_mode: MODES[target.type], p_admin_id: adminId,
      p_campaign_id: request.source.id, p_booklet_id: null,
      p_offers: [{ campaign_id: request.source.id, valid_from: window.validFrom, expires_at: window.expiresAt }],
      // A few spare, in case somebody signs up between the count and the issue.
      p_codes: freshCodes(people + (target.type === 'segment' ? 20 : 0)),
      p_max_uses: target.type === 'print' ? target.maxUses : null,
      p_user_id: target.type === 'customer' ? target.userId : null,
      p_segment: target.type === 'segment' ? target.segment : null,
      p_quantity: target.type === 'print' ? target.quantity : null,
      p_email: request.delivery === 'email',
    })
    if (!error) return { ok: true, batchId: request.id }
    if (REFUSALS[error.code]) return { ok: false, ...REFUSALS[error.code] }
    // The segment outgrew the codes, or a code (or this very request) already exists: go again.
    if (error.code !== 'VA001' && error.code !== '23505') throw error
    lastError = error
  }
  throw lastError
}
