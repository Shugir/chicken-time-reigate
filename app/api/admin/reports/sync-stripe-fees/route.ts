import { NextRequest, NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { requireReports } from '@/lib/reports/require-reports'
import { syncOrderFee } from '@/lib/reports/stripe-fees'
import { isYmd, londonDayStartIso, nextYmd } from '@/lib/reports/periods'

export const dynamic = 'force-dynamic'

// ponytail: 50 orders per call, sequential, to stay inside Stripe rate limits and the
// function timeout. The client calls again while `remaining` is true.
export const SYNC_BATCH = 50

/**
 * POST { from: 'YYYY-MM-DD', to: 'YYYY-MM-DD' } (London days, inclusive)
 * Backfills the real Stripe fee for paid orders in the range that have none yet.
 */
export async function POST(request: NextRequest) {
  const gate = await requireReports()
  if ('response' in gate) return gate.response

  const body = await request.json().catch(() => null) as { from?: unknown; to?: unknown } | null
  if (!isYmd(body?.from) || !isYmd(body?.to) || body.from > body.to) {
    return NextResponse.json({ error: 'from and to must be dates (YYYY-MM-DD), from on or before to.' }, { status: 400 })
  }

  const { data, error } = await supabaseAdmin
    .from('orders')
    .select('id, stripe_payment_intent_id')
    .is('stripe_fee_pence', null)
    .not('stripe_payment_intent_id', 'is', null)
    // Money actually taken: countsAsRevenue, plus orders cancelled after they were charged
    // (same rule as chargedThenCancelled in lib/admin/pipeline.ts).
    .not('status', 'in', '(pending,pending_approval)')
    .or('status.neq.cancelled,accepted_at.not.is.null,refunded_amount.gt.0')
    .gte('created_at', londonDayStartIso(body.from))
    .lt('created_at', londonDayStartIso(nextYmd(body.to)))
    .order('created_at', { ascending: true })
    .limit(SYNC_BATCH + 1)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  const rows = (data ?? []) as { id: string; stripe_payment_intent_id: string }[]
  const batch = rows.slice(0, SYNC_BATCH)
  let synced = 0
  let noFee = 0
  const failed: { id: string; error: string }[] = []
  for (const row of batch) {
    try {
      if (await syncOrderFee(row.id, row.stripe_payment_intent_id)) synced += 1
      else noFee += 1
    } catch (err) {
      failed.push({ id: row.id, error: err instanceof Error ? err.message : 'Stripe lookup failed' })
    }
  }

  return NextResponse.json({ checked: batch.length, synced, noFee, failed, remaining: rows.length > SYNC_BATCH })
}
