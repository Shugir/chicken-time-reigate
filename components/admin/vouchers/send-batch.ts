import type { BatchSummary } from '@/lib/vouchers/issuing'
import { sendNotice } from '@/lib/vouchers/send-notice'
import { api } from './shared'

interface SendAnswer { run: string; taken: number; sent: number; failed: number; dryRun: boolean; error?: string; batch: BatchSummary }

/**
 * One pass over a batch's emails, a few per request, until nothing is left to try. `onAnswer` hears the totals after
 * each request and returns false to stop, which gives null. Otherwise the result says what to tell staff.
 */
export async function sendBatch(
  batchId: string, onAnswer: (totals: { sent: number; failed: number }, batch: BatchSummary) => boolean = () => true,
): Promise<{ ok: boolean; text: string } | null> {
  const totals = { sent: 0, failed: 0 }
  let failure: string | undefined
  let run: string | undefined
  for (;;) {
    const answer = await api<SendAnswer>(`batches/${batchId}/send`, 'POST', { run })
    run = answer.run
    totals.sent += answer.sent
    totals.failed += answer.failed
    failure = answer.error ?? failure
    const goOn = onAnswer({ ...totals }, answer.batch)
    if (answer.dryRun) {
      return { ok: false, text: 'Email is not set up on this server, so nothing was sent. The vouchers are in the customers’ wallets and the emails stay unsent.' }
    }
    if (answer.taken === 0) return sendNotice({ ...totals, error: failure }, answer.batch)
    if (!goOn) return null
  }
}
