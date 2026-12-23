// Why a voucher cannot be used, as data the checkout can act on plus one plain sentence.

import { MAX_VOUCHERS_PER_ORDER } from './session'

export type VoucherRefusal =
  | { reason: 'invalid_code' | 'not_found' | 'sign_in_required' | 'wrong_account' | 'inactive' | 'expired' }
  | { reason: 'used_up' | 'in_use' | 'first_order_only' | 'too_many_vouchers' | 'needs_postcode' | 'no_benefit' }
  | { reason: 'not_started'; validFrom: string | null }
  | { reason: 'rate_limited'; retryAfterSeconds: number }
  | { reason: 'not_stackable'; conflictsWith: 'promo_code' | 'reward' | 'voucher' }
  | { reason: 'min_spend'; shortfallPence: number; benefit: string }
  | { reason: 'wrong_channel'; requires: 'delivery' | 'pickup' }
  | { reason: 'missing_deal'; deals: { id: string; name: string }[] }
  | { reason: 'missing_item'; item: { id: string; name: string } }
  | { reason: 'missing_choice'; deals: { id: string; name: string }[]; items: { id: string; name: string }[] }
  | { reason: 'outside_window'; days: number[]; startTime: string | null; endTime: string | null }

const pounds = (pence: number) => `£${(pence / 100).toFixed(2)}`
const ukDate = (iso: string) =>
  new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'Europe/London' })
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

function windowText(r: { days: number[]; startTime: string | null; endTime: string | null }): string {
  const days = r.days.length === 7 ? 'every day' : r.days.map((d) => DAYS[d]).join(', ')
  return r.startTime && r.endTime ? `${days}, ${r.startTime}–${r.endTime}` : days
}

/** "Wings, Fries or Cola", or the first two and "another item in the offer" for a long list. */
function anyOf(names: string[]): string {
  if (names.length === 0) return 'an item in the offer'
  const shown = names.length > 3 ? [...names.slice(0, 2), 'another item in the offer'] : names
  return shown.length === 1 ? shown[0] : `${shown.slice(0, -1).join(', ')} or ${shown.at(-1)}`
}

export function refusalMessage(r: VoucherRefusal): string {
  switch (r.reason) {
    case 'invalid_code':      return 'That code does not look right. Please check the 12 digits.'
    case 'not_found':         return 'We could not find that voucher.'
    case 'sign_in_required':  return 'Sign in to use this voucher. It is saved to an account.'
    case 'wrong_account':     return 'This voucher belongs to another account.'
    case 'inactive':          return 'This voucher is not active.'
    case 'not_started':       return r.validFrom ? `This voucher unlocks on ${ukDate(r.validFrom)}.` : 'This voucher is not valid yet.'
    case 'expired':           return 'This voucher has expired.'
    case 'used_up':           return 'This voucher has already been used.'
    case 'in_use':            return 'This voucher is being used in another checkout. Please try again shortly.'
    case 'first_order_only':  return 'This voucher is for first orders only.'
    case 'too_many_vouchers': return `You can use up to ${MAX_VOUCHERS_PER_ORDER} vouchers on one order.`
    case 'needs_postcode':    return 'Enter your postcode to use this delivery voucher.'
    case 'no_benefit':        return 'This voucher would not save you anything on this order.'
    case 'rate_limited':      return 'Too many incorrect codes. Please try again in 10 minutes.'
    case 'not_stackable':     return `This voucher cannot be combined with ${
      { reward: 'a loyalty reward', promo_code: 'a promo code', voucher: 'the other vouchers on this order' }[r.conflictsWith]}.`
    case 'min_spend':         return `Add ${pounds(r.shortfallPence)} more to unlock ${r.benefit}.`
    case 'wrong_channel':     return `This voucher is for ${r.requires === 'pickup' ? 'collection (pickup)' : 'delivery'} orders only.`
    case 'missing_deal':      return `Add ${r.deals.length > 0 ? anyOf(r.deals.map((d) => d.name)) : 'the matching deal'} to use this voucher.`
    case 'missing_choice':    return `Add ${anyOf([...r.deals, ...r.items].map((x) => x.name))} to use this voucher.`
    case 'missing_item':      return `Add ${r.item.name} to your basket to get it free.`
    case 'outside_window':    return `This voucher is valid ${windowText(r)} (UK time).`
  }
}

/** SQLSTATEs raised by reserve_voucher. Anything else is a database fault, not a refusal. */
const RESERVE_REFUSALS: Record<string, VoucherRefusal> = {
  VC001: { reason: 'not_found' },
  VC002: { reason: 'inactive' },
  VC003: { reason: 'not_started', validFrom: null },
  VC004: { reason: 'expired' },
  VC005: { reason: 'wrong_account' },
  VC006: { reason: 'in_use' },
  VC007: { reason: 'first_order_only' },
  VC008: { reason: 'not_stackable', conflictsWith: 'voucher' },
  VC010: { reason: 'too_many_vouchers' },
}
export const refusalForSqlState = (code: string | undefined): VoucherRefusal | null =>
  RESERVE_REFUSALS[code ?? ''] ?? null

/** SQLSTATEs raised by claim_voucher. */
export const refusalForClaim = (code: string | undefined): VoucherRefusal | null =>
  code === 'VC009' ? { reason: 'wrong_account' } : refusalForSqlState(code)

/** The response body and status every voucher refusal is reported with. */
export function refusalResponse(refusal: VoucherRefusal) {
  const limited = refusal.reason === 'rate_limited'
  return {
    body: { valid: false as const, error: refusalMessage(refusal), ...refusal },
    init: limited
      ? { status: 429, headers: { 'Retry-After': String(refusal.retryAfterSeconds) } }
      : { status: 422 },
  }
}
