// What support sees for one code: its real state now, not just the stored status.
// Pure and safe in the browser; lib/vouchers/inspect-server.ts loads it.

import type { CampaignInput } from './campaign'

export interface Redemption {
  id: string
  order_id: string | null
  state: 'reserved' | 'redeemed' | 'released' | 'refunded'
  discount_pence: number
  source_channel: 'manual' | 'qr_scan' | 'dashboard_click'
  reserved_until: string
  redeemed_at: string | null
  created_at: string
  orders: { short_ref: string; status: string; total_amount: number | string } | null
}

export interface InspectedVoucher {
  id: string
  code: string
  status: 'active' | 'paused' | 'revoked'
  max_uses: number
  uses_count: number
  valid_from: string
  expires_at: string
  claimed_at: string | null
  created_at: string
  assigned_user_id: string | null
  owner: VoucherCustomer | null
  voucher_campaigns: CampaignInput
  voucher_batches: { batch_name: string } | null
  voucher_redemptions: Redemption[]
}

export interface VoucherCustomer { user_id: string; email: string; full_name: string | null; phone: string | null }

export const VOUCHER_ACTIONS = ['extend', 'add_use', 'pause', 'resume', 'revoke'] as const
export type VoucherAction = (typeof VOUCHER_ACTIONS)[number]

/** Holds that can still be paid for. A lapsed one is only tidied up at the next checkout. */
export const liveHolds = (v: Pick<InspectedVoucher, 'voucher_redemptions'>, now: number) =>
  v.voucher_redemptions.filter((r) => r.state === 'reserved' && Date.parse(r.reserved_until) >= now).length

export type LiveStatus = 'active' | 'in_checkout' | 'upcoming' | 'paused' | 'expired' | 'used' | 'revoked'

export function liveStatus(v: Omit<InspectedVoucher, 'owner'>, now: number): LiveStatus {
  if (v.status === 'revoked') return 'revoked'
  if (v.uses_count >= v.max_uses) return 'used'
  if (Date.parse(v.expires_at) <= now) return 'expired'
  if (v.status === 'paused') return 'paused'
  if (Date.parse(v.valid_from) > now) return 'upcoming'
  return v.uses_count + liveHolds(v, now) >= v.max_uses ? 'in_checkout' : 'active'
}
