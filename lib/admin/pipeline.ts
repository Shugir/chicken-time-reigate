// The live pipeline the dashboard renders. `pending_approval` — not `pending` — is the
// one status a human has to act on, because the kitchen only lists authorised orders
// (see app/api/kitchen/orders/route.ts). `pending` is an abandoned checkout.

export const PIPELINE_STATUSES = [
  'pending_approval',
  'preparing',
  'ready',
  'dispatched',
  'delivered',
] as const

export interface Pipeline {
  pending_approval: number
  preparing: number
  ready: number
  dispatched: number
  delivered: number
  failed: number
}

export function countPipeline(rows: { status: string }[]): Pipeline {
  const counts: Pipeline = {
    pending_approval: 0,
    preparing: 0,
    ready: 0,
    dispatched: 0,
    delivered: 0,
    failed: 0,
  }
  for (const row of rows) {
    if (row.status in counts) counts[row.status as keyof Pipeline] += 1
  }
  return counts
}
