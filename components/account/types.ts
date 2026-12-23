// Shapes the account hub reads back from Supabase and its own APIs. Kept in one
// place so every tab component agrees on them.

import type { LoyaltyRates } from '@/lib/loyalty/rates'

export interface OrderItem {
  id: string
  menu_item_id?: string | null
  item_name: string
  quantity: number
  unit_price: number
  extras: { name: string; price: number; qty?: number; category?: string }[] | null
  removals: string[] | null
  spicy_level?: string | null
  additions?: string[] | null
  notes: string | null
}

export interface Order {
  id: string
  status: string
  order_type: string | null
  delivery_status: string | null
  total_amount: number
  created_at: string
  /** When the kitchen accepted; null while awaiting, or declined. */
  accepted_at?: string | null
  /** Why the kitchen declined. PII-free and shown only on a declined order. */
  rejection_reason?: string | null
  customer_name: string | null
  customer_phone: string | null
  delivery_address: string | null
  delivery_postcode: string | null
  customer_notes: string | null
  promo_code_used: string | null
  discount_applied: number
  applied_deals: { deal_id: string; name: string; type: string; savings: number }[] | null
  order_items: OrderItem[]
}

export interface PromoCode {
  code: string
  discount_type: 'percentage' | 'flat'
  discount_value: number
  min_order_amount: number
}

export interface Profile {
  full_name: string | null
  phone: string | null
  address: string | null
}

export interface Tier {
  id: string
  name: string
  threshold: number
  multiplier: number
  sort_order: number
}

export interface WalletReward {
  id: string
  title: string
  benefit: string
  points_cost: number
  min_order_amount: number
  status: 'eligible' | 'redeemed' | 'tier_locked' | 'unaffordable'
  points_needed: number
  days_until_expiry: number | null
  expiring_soon: boolean
}

/** Mirror of GET /api/rewards, narrowed to what the hub shows. */
export interface Wallet {
  authenticated: boolean
  balance: number
  lifetime_points_earned: number
  tier: Tier | null
  next_tier: Tier | null
  points_to_next_tier: number | null
  tier_progress_pct: number
  rates: LoyaltyRates
  rewards: WalletReward[]
}

export type TabId = 'active' | 'history' | 'offers' | 'rewards' | 'profile' | 'account'

export const TAB_IDS: TabId[] = ['active', 'history', 'offers', 'rewards', 'profile', 'account']

/** Anything unknown in the URL resolves to Active rather than a blank panel. */
export function parseTab(value: string | null | undefined): TabId {
  return TAB_IDS.includes(value as TabId) ? (value as TabId) : 'active'
}
