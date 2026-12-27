// The rules behind /admin/customers. Pure, and safe in the browser: the routes do the I/O.

import { cleanText } from '@/lib/account/address-book'
import { isValidUKPhone } from '@/lib/account/sign-up'
import { BOM, csvCell, type Cell } from '@/lib/reports/doc'
import { londonYmd } from '@/lib/reports/periods'
import { ownerAccountError } from '@/lib/staff/promote'
import { isUuid } from '@/lib/vouchers/campaign'

export const CUSTOMERS_PER_PAGE = 25
export const NOTES_MAX = 2000
export const REASON_MAX = 200

/** One row of admin_customer_directory (supabase/migrations/20270109000000_customer_console.sql). */
export interface CustomerRow {
  id: string
  email: string | null
  full_name: string | null
  phone: string | null
  joined_at: string
  is_suspended: boolean
  /** Set when the account belongs to a member of staff. */
  staff_role: string | null
  loyalty_points: number
  lifetime_points: number
  tier_id: string | null
  tier_name: string | null
  tier_is_manual: boolean
  marketing: 'opted_in' | 'not_opted_in' | 'unsubscribed'
  orders: number
  spend_pence: number
  last_order_at: string | null
  active_vouchers: number
}
export interface Tier { id: string; name: string }

export const MARKETING_LABEL: Record<CustomerRow['marketing'], string> = {
  opted_in: 'Opted in', not_opted_in: 'Not opted in', unsubscribed: 'Unsubscribed',
}

// ---- Finding customers ------------------------------------------------------------------

export const ORDER_FILTERS = [
  { id: 'all', label: 'Any number of orders' },
  { id: 'vip', label: 'VIP regulars (5 or more)' },
  { id: 'some', label: '1 to 4 orders' },
  { id: 'none', label: 'No orders yet' },
] as const
export const MARKETING_FILTERS = [
  { id: 'all', label: 'Any marketing choice' },
  { id: 'opted_in', label: 'Opted in' },
  { id: 'not_opted_in', label: 'Not opted in' },
  { id: 'unsubscribed', label: 'Unsubscribed' },
] as const
export const STATUS_FILTERS = [
  { id: 'all', label: 'Active and suspended' },
  { id: 'active', label: 'Active' },
  { id: 'suspended', label: 'Suspended' },
] as const
export const SORTS = [
  { id: 'recent', label: 'Latest order' },
  { id: 'spend', label: 'Highest spend' },
  { id: 'orders', label: 'Most orders' },
  { id: 'points', label: 'Most points' },
  { id: 'newest', label: 'Newest account' },
  { id: 'name', label: 'Name' },
] as const

export interface SearchTerms { p_text?: string; p_phone?: string; p_postcode?: string; p_ref?: string; p_order_id?: string }

/** What a search box entry could mean. A customer matching any one of these is found. */
export function searchTerms(q: unknown): SearchTerms {
  const text = typeof q === 'string' ? cleanText(q)?.slice(0, 100) : null
  if (!text) return {}
  const terms: SearchTerms = { p_text: text }

  if (/^[+\d\s().-]+$/.test(text)) {
    const digits = text.replace(/[^\d+]/g, '').replace(/^(\+44|0044|0)/, '').replace(/\D/g, '')
    if (digits.length >= 4) terms.p_phone = digits
  }
  const compact = text.replace(/\s/g, '').toUpperCase()
  if (/^[A-Z]{1,2}\d[A-Z\d]?(\d[A-Z]{0,2})?$/.test(compact)) terms.p_postcode = compact
  const ref = compact.replace(/^#/, '')
  if (/^[0-9A-F]{6}$/.test(ref)) terms.p_ref = ref
  if (isUuid(text)) terms.p_order_id = text.toLowerCase()
  return terms
}

const oneOf = (options: readonly { id: string }[], value: unknown) =>
  options.some((o) => o.id === value) ? (value as string) : options[0].id

/** The search and filters as admin_customer_directory takes them. Anything unknown means "all". */
export function directoryArgs(body: Record<string, unknown>) {
  return {
    ...searchTerms(body.q),
    p_orders: oneOf(ORDER_FILTERS, body.orders),
    p_tier: isUuid(body.tier) ? body.tier : null,
    p_marketing: oneOf(MARKETING_FILTERS, body.marketing),
    p_status: oneOf(STATUS_FILTERS, body.status),
    p_sort: oneOf(SORTS, body.sort),
  }
}

// ---- Changing one -----------------------------------------------------------------------

export interface CustomerChanges {
  full_name?: string | null
  phone?: string | null
  internal_notes?: string | null
  is_suspended?: boolean
  /** A tier id, or 'auto' to follow lifetime points. */
  tier?: string
}
type Checked = { ok: true; changes: CustomerChanges; reason: string | null } | { ok: false; error: string }

/** Only the fields named here can be changed; anything else in the body is ignored. */
export function checkCustomerChanges(body: Record<string, unknown>): Checked {
  const no = (error: string): Checked => ({ ok: false, error })
  const isText = (v: unknown): v is string | null => v === null || typeof v === 'string'
  const { full_name, phone, internal_notes, is_suspended, tier } = body
  const reason = cleanText(body.reason as string)?.slice(0, REASON_MAX) ?? null
  const changes: CustomerChanges = {}

  if (full_name !== undefined) {
    const name = isText(full_name) ? cleanText(full_name) : undefined
    if (name === undefined || (name && name.length > 100)) return no('Enter a name of up to 100 characters.')
    changes.full_name = name
  }
  if (phone !== undefined) {
    const number = isText(phone) ? cleanText(phone) : undefined
    if (number === undefined || (number && !isValidUKPhone(number))) return no('Enter a valid UK phone number.')
    changes.phone = number
  }
  if (internal_notes !== undefined) {
    if (!isText(internal_notes) || (internal_notes ?? '').trim().length > NOTES_MAX) return no(`Keep the notes under ${NOTES_MAX} characters.`)
    changes.internal_notes = internal_notes?.trim() || null
  }
  if (is_suspended !== undefined) {
    if (typeof is_suspended !== 'boolean') return no('Choose active or suspended.')
    if (is_suspended && !reason) return no('Give a reason for suspending this account.')
    changes.is_suspended = is_suspended
  }
  if (tier !== undefined) {
    if (tier !== 'auto' && !isUuid(tier)) return no('Choose a tier from the list.')
    changes.tier = tier
  }
  return Object.keys(changes).length ? { ok: true, changes, reason } : no('Nothing to change.')
}

/** Staff have customer accounts too. Theirs are changed by an owner or admin, an owner's only by an owner. */
export function staffAccountError(callerRole: string, targetRole: string | null): string | null {
  if (!targetRole) return null
  if (callerRole !== 'owner' && callerRole !== 'admin') return 'Only an owner or admin can change a staff account'
  return ownerAccountError(callerRole, targetRole)
}

// ---- Showing them -----------------------------------------------------------------------

const ukDate = (iso: string | null) => (iso ? londonYmd(iso).split('-').reverse().join('/') : '')

const CSV: [string, (c: CustomerRow) => Cell, 'money'?][] = [
  ['Name', (c) => c.full_name], ['Email', (c) => c.email], ['Phone', (c) => c.phone],
  ['Status', (c) => (c.is_suspended ? 'Suspended' : 'Active')],
  ['Orders', (c) => c.orders], ['Lifetime spend (GBP)', (c) => c.spend_pence, 'money'], ['Last order', (c) => ukDate(c.last_order_at)],
  ['Points', (c) => c.loyalty_points], ['Lifetime points', (c) => c.lifetime_points], ['Tier', (c) => c.tier_name],
  ['Active vouchers', (c) => c.active_vouchers], ['Email marketing', (c) => MARKETING_LABEL[c.marketing]],
  ['Joined', (c) => ukDate(c.joined_at)], ['Staff role', (c) => c.staff_role],
]

export const customersCsv = (rows: CustomerRow[]) =>
  BOM + [CSV.map(([label]) => csvCell(label)), ...rows.map((c) => CSV.map(([, value, kind]) => csvCell(value(c), kind)))]
    .map((cells) => `${cells.join(',')}\r\n`).join('')

export interface ActionDetail {
  reason?: string
  changes?: Record<string, { from: unknown; to: unknown }>
  points?: number
  balance?: number
  from?: string
  to?: string
}

/** One line of the account's activity, in words. */
export function describeAction(action: string, detail: ActionDetail, tiers: Tier[]): string {
  const { changes = {}, reason, points = 0, from, to } = detail
  const why = reason ? `. Reason: ${reason}` : ''
  const say = (v: unknown) => (v === null || v === undefined ? 'none' : String(v))
  const tierName = (id: unknown) => (id ? tiers.find((t) => t.id === id)?.name ?? 'a deleted tier' : 'none')
  switch (action) {
    case 'suspended': return `Suspended${why}`
    case 'reactivated': return `Reactivated${why}`
    case 'points': return `${Math.abs(points).toLocaleString('en-GB')} points ${points < 0 ? 'removed' : 'added'}${why}`
    case 'password_reset': return 'Password reset email requested'
    case 'address_added': return `Address added: ${to}`
    case 'address_changed': return `Address changed: ${from} to ${to}`
    case 'address_deleted': return `Address deleted: ${from}`
    case 'tier': {
      const { current_tier_id: tier, tier_is_manual: manual } = changes
      const how = manual ? (manual.to ? 'set by hand' : 'following points') : ''
      if (!tier) return (manual?.to ? 'Tier fixed by hand' : 'Tier follows points again') + why
      return [`Tier: ${tierName(tier.from)} to ${tierName(tier.to)}`, how].filter(Boolean).join(', ') + why
    }
    case 'profile':
      return Object.entries(changes).map(([key, c]) =>
        key === 'internal_notes' ? 'Staff notes changed' : `${key === 'full_name' ? 'Name' : 'Phone'}: ${say(c.from)} to ${say(c.to)}`).join('. ')
    default: return action.replaceAll('_', ' ')
  }
}

/** The receipts page opens on today, so the link has to carry the order's own day. */
export function receiptsLink(order: { id: string; created_at: string }): string {
  const day = londonYmd(order.created_at)
  return `/admin/receipts?${new URLSearchParams({ q: order.id, date_from: day, date_to: day })}`
}
