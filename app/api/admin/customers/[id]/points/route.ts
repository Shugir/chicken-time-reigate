import { cleanText } from '@/lib/account/address-book'
import { customerChangeRoute, ok, recordDone } from '@/lib/customers/admin-route'
import { REASON_MAX } from '@/lib/customers/console'
import { adjustPoints } from '@/lib/loyalty/adjust-points'
import { refuse } from '@/lib/vouchers/admin-route'

/** Add or take away points. The customer sees the reason in their points history. */
export const POST = customerChangeRoute<{ id: string }>(async ({ params: { id }, perms, body }) => {
  const reason = cleanText(body.reason as string)?.slice(0, REASON_MAX)
  if (!reason) return refuse(400, 'Give a reason for the change.')
  const result = await adjustPoints(id, body.delta, reason)
  if (!result.ok) return refuse(result.status, result.error)
  await recordDone(perms, id, 'points', { points: result.applied, balance: result.balance, reason })
  return ok({ balance: result.balance, applied: result.applied })
}, 'Loyalty')
