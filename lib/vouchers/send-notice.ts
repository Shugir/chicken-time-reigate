import type { BatchSummary } from './issuing'

export interface SendTotals { sent: number; failed: number; error?: string | null }

/** What staff are told once an email pass has nothing left to try. Never empty: a pass that sent nothing says why. */
export function sendNotice(total: SendTotals, batch: Pick<BatchSummary, 'emails_unconfirmed'>): { ok: boolean; text: string } {
  const count = (n: number) => n.toLocaleString('en-GB')
  if (total.failed) {
    const sent = total.sent ? `${count(total.sent)} sent. ` : ''
    const why = total.error ? ` The mail service said: ${total.error}` : ''
    return { ok: false, text: `${sent}${count(total.failed)} could not be sent. Use “Resume emails” to try them again.${why}` }
  }
  if (batch.emails_unconfirmed) {
    return { ok: false, text: `The mail service did not confirm ${count(batch.emails_unconfirmed)} of these emails. Wait 5 minutes, then use “Resume emails”. Nobody is emailed twice.` }
  }
  if (total.sent) return { ok: true, text: `${count(total.sent)} ${total.sent === 1 ? 'email' : 'emails'} sent.` }
  return { ok: false, text: 'Nothing was sent. Customers who have unsubscribed and vouchers that are revoked, used or expired are skipped.' }
}
