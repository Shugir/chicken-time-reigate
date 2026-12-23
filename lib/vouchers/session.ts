// The vouchers a customer has picked but not paid with yet. They live in sessionStorage next
// to the cart, so they survive moving around the site, signing in and the trip to Stripe.

import { parseVoucherCode } from './code'

/** The same number as in reserve_voucher, which has the last word. */
export const MAX_VOUCHERS_PER_ORDER = 3

export type VoucherSource = 'manual' | 'qr_scan' | 'dashboard_click'
export interface ChosenVoucher { code: string; source: VoucherSource }

const KEY = 'checkoutVoucher'
/** Carries the whole new choice, so an open checkout follows it without reading storage. */
export const VOUCHERS_CHOSEN_EVENT = 'ct:vouchers-chosen'
export interface VouchersChosen {
  vouchers: ChosenVoucher[]
  /** The code just added, which is to be checked even if it was refused before. */
  added: string | null
}

export function readChosenVouchers(): ChosenVoucher[] {
  try {
    const stored = JSON.parse(sessionStorage.getItem(KEY) ?? '[]') as Partial<ChosenVoucher>[] | Partial<ChosenVoucher>
    // A tab opened before orders could take several vouchers holds a single one.
    return [stored].flat().flatMap((v) => {
      const code = parseVoucherCode(v?.code)
      return code ? [{ code, source: v.source ?? 'manual' }] : []
    }).slice(0, MAX_VOUCHERS_PER_ORDER)
  } catch {
    return []
  }
}

function keep(vouchers: ChosenVoucher[]): void {
  try {
    if (vouchers.length > 0) sessionStorage.setItem(KEY, JSON.stringify(vouchers))
    else sessionStorage.removeItem(KEY)
  } catch {
    // blocked storage: an open checkout still gets the choice through the event
  }
}
function choose(vouchers: ChosenVoucher[], added: string | null): void {
  keep(vouchers)
  window.dispatchEvent(new CustomEvent<VouchersChosen>(VOUCHERS_CHOSEN_EVENT, { detail: { vouchers, added } }))
}

/** Drops one code, or all, without telling the checkout, which may still be explaining why. */
export function forgetStoredVouchers(code?: string): void {
  keep(code ? readChosenVouchers().filter((v) => v.code !== code) : [])
}

/** False when the order already has as many vouchers as it can take. */
export function addVoucher(voucher: ChosenVoucher): boolean {
  const chosen = readChosenVouchers()
  const known = chosen.some((v) => v.code === voucher.code)
  if (!known && chosen.length >= MAX_VOUCHERS_PER_ORDER) return false
  choose(known ? chosen.map((v) => (v.code === voucher.code ? voucher : v)) : [...chosen, voucher], voucher.code)
  return true
}

export function removeVoucher(code: string): void {
  choose(readChosenVouchers().filter((v) => v.code !== code), null)
}
