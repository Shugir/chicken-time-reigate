import { supabaseAdmin } from '@/lib/supabase-admin'
import { generateVoucherCode } from './code'
import { slotDays, validityWindow, type BookletSlot } from './booklet'
import { MAX_PRINT_CODES, type BatchSummary, type IssueRequest, type Segment } from './issuing'

/** Who the segment means right now, and how many of them agreed to marketing email. */
export async function countSegment(segment: Segment): Promise<{ customers: number; emailable: number }> {
  const { data, error } = await supabaseAdmin.rpc('voucher_segment_counts', { p_segment: segment }).single()
  if (error) throw error
  return data as { customers: number; emailable: number }
}

/** What these customers chose about marketing email. Somebody who never chose is in neither list. */
export async function emailChoices(userIds: string[]): Promise<{ optedIn: Set<string>; unsubscribed: Set<string> }> {
  const { data, error } = await supabaseAdmin
    .from('customer_marketing_preferences').select('user_id, marketing_email_opt_in, marketing_unsubscribed_at').in('user_id', userIds)
  if (error) throw error
  const ids = (keep: (row: NonNullable<typeof data>[number]) => boolean) => new Set((data ?? []).filter(keep).map((row) => row.user_id as string))
  return { optedIn: ids((r) => r.marketing_email_opt_in && !r.marketing_unsubscribed_at), unsubscribed: ids((r) => !!r.marketing_unsubscribed_at) }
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
  VA006: { status: 409, error: 'That booklet is switched off or no longer exists.' },
}

interface Offer { campaign_id: string; slot_label?: string | null; valid_from: string; expires_at: string }

/** What each person gets: one voucher, or one for every slot of the booklet with its own dates. */
async function offersOf({ source, validFrom, validUntil }: IssueRequest): Promise<Offer[]> {
  const offer = (from: string, until: string) => {
    const window = validityWindow(from, until)
    return { valid_from: window.validFrom, expires_at: window.expiresAt }
  }
  if (source.type === 'campaign') return [{ campaign_id: source.id, ...offer(validFrom, validUntil!) }]
  const { data, error } = await supabaseAdmin
    .from('voucher_booklet_slots').select('campaign_id, label, start_offset_days, duration_days').eq('booklet_id', source.id).order('slot_order')
  if (error) throw error
  return ((data ?? []) as BookletSlot[]).map((slot) => {
    const { from, until } = slotDays(slot, validFrom)
    return { campaign_id: slot.campaign_id, slot_label: slot.label, ...offer(from, until) }
  })
}

/** Issues the batch in one database transaction. Throws only on a database fault. */
export async function issueBatch(
  request: IssueRequest, adminId: string | null,
): Promise<{ ok: true; batchId: string } | { ok: false; status: number; error: string }> {
  const { target, source } = request
  const booklet = source.type === 'booklet'
  const offers = await offersOf(request)
  if (offers.length === 0) return { ok: false, ...REFUSALS.VA006 }
  // Deleting a campaign takes it out of its booklets.
  if (booklet && offers.length < 2) return { ok: false, status: 409, error: 'That booklet has fewer than 2 vouchers. Edit it and add another first.' }
  if (target.type === 'print' && target.quantity * offers.length > MAX_PRINT_CODES) {
    const most = Math.floor(MAX_PRINT_CODES / offers.length).toLocaleString('en-GB')
    return { ok: false, status: 400, error: `This booklet has ${offers.length} vouchers, so print up to ${most} booklets at a time.` }
  }
  let lastError: unknown
  for (let attempt = 0; attempt < 3; attempt++) {
    const people = target.type === 'segment' ? (await countSegment(target.segment)).customers : target.type === 'print' ? target.quantity : 1
    const { error } = await supabaseAdmin.rpc('issue_voucher_batch', {
      p_id: request.id, p_name: request.name, p_mode: MODES[target.type], p_admin_id: adminId,
      p_campaign_id: booklet ? null : source.id, p_booklet_id: booklet ? source.id : null, p_offers: offers,
      // A few spare, in case somebody signs up between the count and the issue.
      p_codes: freshCodes((people + (target.type === 'segment' ? 20 : 0)) * offers.length),
      p_max_uses: target.type === 'print' ? target.maxUses : null,
      p_user_id: target.type === 'customer' ? target.userId : null,
      p_segment: target.type === 'segment' ? target.segment : null,
      p_quantity: target.type === 'print' ? target.quantity : null,
      p_email: request.delivery === 'email',
    })
    if (!error) return { ok: true, batchId: request.id }
    if (booklet && error.code === 'VA004') return { ok: false, status: 409, error: 'One of the campaigns in that booklet is switched off.' }
    if (target.type === 'customer' && error.code === 'VA005') {
      return { ok: false, status: 422, error: 'This customer has unsubscribed from voucher emails. Add the voucher to their wallet without an email instead.' }
    }
    if (REFUSALS[error.code]) return { ok: false, ...REFUSALS[error.code] }
    // The segment outgrew the codes, or a code (or this very request) already exists: go again.
    if (error.code !== 'VA001' && error.code !== '23505') throw error
    lastError = error
  }
  throw lastError
}
