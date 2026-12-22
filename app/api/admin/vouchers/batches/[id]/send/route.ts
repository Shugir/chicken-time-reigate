import { NextResponse } from 'next/server'
import { readBody, refuse, voucherAdminRoute } from '@/lib/vouchers/admin-route'
import { isUuid } from '@/lib/vouchers/campaign'
import { dispatchBatchEmails } from '@/lib/vouchers/dispatch'
import { loadBatches } from '@/lib/vouchers/issuing-server'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

/**
 * Sends the next few emails of a batch. Pass back the `run` from the first answer until
 * `taken` is 0. A new call without it starts a new pass, which retries what failed.
 */
export const POST = voucherAdminRoute<{ id: string }>(async ({ request, params }) => {
  const [batch] = isUuid(params.id) ? await loadBatches(params.id) : []
  if (!batch) return refuse(404, 'Batch not found.')
  // Welcome vouchers have their own email, retried when the customer next visits.
  if (batch.issuance_mode === 'signup_auto') return refuse(409, 'Welcome emails are sent when a customer signs up.')

  const { run } = await readBody(request)
  const started = typeof run === 'string' && !Number.isNaN(Date.parse(run)) ? run : new Date().toISOString()
  const result = await dispatchBatchEmails(params.id, started)
  const [after] = await loadBatches(params.id)
  return NextResponse.json({ ...result, run: started, batch: after })
})
