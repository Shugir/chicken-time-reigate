// The customer's voucher wallet: which list a voucher belongs in and what its ticket says.
// Pure and safe in the browser; lib/vouchers/wallet-server.ts loads the rows.

import type { VoucherOfferType, VoucherRules } from './evaluate'

export interface WalletVoucher {
  id: string
  code: string
  title: string
  subtitle: string | null
  offerType: VoucherOfferType
  /** "£5 off", "Free delivery". */
  benefit: string
  minOrderPence: number
  channel: 'all' | 'delivery' | 'pickup'
  dealIds: string[]
  /** "Selected deals only", or empty when it is for the whole order. */
  limits?: string
  usesRemaining: number
  maxUses: number
  validFrom: string
  expiresAt: string
}

export interface VoucherWallet {
  available: WalletVoucher[]
  upcoming: WalletVoucher[]
  used: WalletVoucher[]
  expired: WalletVoucher[]
  totalSavedPence: number
}

export interface WalletRow {
  id: string
  code: string
  status: 'active' | 'paused' | 'revoked'
  valid_from: string
  expires_at: string
  max_uses: number
  uses_count: number
  voucher_campaigns: Pick<VoucherRules,
    'offer_type' | 'discount_pence' | 'discount_percent' | 'min_order_pence' | 'applicable_deal_ids' | 'applicable_item_ids' | 'order_channel'
  > & { customer_title: string; customer_subtitle: string | null }
}

/** What the offer gives, in as few words as possible. Fits "Add £3.50 more to unlock …". */
export function benefitLabel(rules: Pick<VoucherRules, 'offer_type' | 'discount_pence' | 'discount_percent'>): string {
  switch (rules.offer_type) {
    case 'free_item': return 'your free item'
    case 'free_delivery': return 'free delivery'
    case 'percent_cart':
    case 'deal_percent': return `${Number(rules.discount_percent ?? 0)}% off`
    default: {
      const pence = rules.discount_pence ?? 0
      return `£${pence % 100 === 0 ? pence / 100 : (pence / 100).toFixed(2)} off`
    }
  }
}

/** What the offer is limited to, in a few words. The ticket's own title says what is free or on offer. */
export function targetLabel(rules: Pick<VoucherRules, 'offer_type' | 'applicable_deal_ids' | 'applicable_item_ids'>): string {
  const deals = rules.applicable_deal_ids.length > 0
  if (rules.offer_type === 'free_item') return deals ? 'With selected deals' : ''
  const items = rules.applicable_item_ids.length > 0
  const what = deals && items ? 'deals and items' : deals ? 'deals' : items ? 'items' : ''
  return what && `Selected ${what} only`
}

function toWalletVoucher(row: WalletRow): WalletVoucher {
  const campaign = row.voucher_campaigns
  return {
    id: row.id, code: row.code, title: campaign.customer_title, subtitle: campaign.customer_subtitle,
    offerType: campaign.offer_type, benefit: benefitLabel(campaign), minOrderPence: campaign.min_order_pence,
    channel: campaign.order_channel, dealIds: campaign.applicable_deal_ids, limits: targetLabel(campaign),
    usesRemaining: Math.max(0, row.max_uses - row.uses_count), maxUses: row.max_uses,
    validFrom: row.valid_from, expiresAt: row.expires_at,
  }
}

/** Soonest to expire (or unlock) first. A paused or revoked voucher that was not spent is left out. */
export function groupWallet(rows: WalletRow[], now: number): Omit<VoucherWallet, 'totalSavedPence'> {
  const wallet: Omit<VoucherWallet, 'totalSavedPence'> = { available: [], upcoming: [], used: [], expired: [] }
  const byExpiry = [...rows].sort((a, b) => Date.parse(a.expires_at) - Date.parse(b.expires_at))
  for (const row of byExpiry) {
    const voucher = toWalletVoucher(row)
    if (row.uses_count >= row.max_uses) wallet.used.push(voucher)
    else if (row.status !== 'active') continue
    else if (Date.parse(row.expires_at) <= now) wallet.expired.push(voucher)
    else if (Date.parse(row.valid_from) > now) wallet.upcoming.push(voucher)
    else wallet.available.push(voucher)
  }
  wallet.upcoming.sort((a, b) => Date.parse(a.validFrom) - Date.parse(b.validFrom))
  wallet.used.reverse()
  wallet.expired.reverse()
  return wallet
}

const EXPIRING_MS = 48 * 60 * 60 * 1000
export const isExpiringSoon = (voucher: Pick<WalletVoucher, 'expiresAt'>, now: number) =>
  Date.parse(voucher.expiresAt) - now <= EXPIRING_MS

/** Where "Apply & Order" goes: the deals the voucher is for, or the menu. */
export function orderPathFor(voucher: Pick<WalletVoucher, 'dealIds'>): string {
  if (voucher.dealIds.length === 0) return '/order'
  return voucher.dealIds.length === 1 ? `/deals/${voucher.dealIds[0]}` : '/deals'
}
