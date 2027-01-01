import type { RefundReceiptData } from './refund-receipt'

/**
 * Asks the server for refund slips this device must print now: one refund, or every recent one
 * still waiting. Each slip is handed out once, whichever screen or device asks first.
 */
export async function claimRefundSlips(id?: string): Promise<RefundReceiptData[]> {
  const res = await fetch('/api/refunds/claim-print', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id }),
  })
  if (!res.ok) throw new Error(`refund slips: ${res.status}`)
  return (await res.json()).receipts
}
