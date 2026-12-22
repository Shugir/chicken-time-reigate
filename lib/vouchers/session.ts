// The voucher a customer has picked but not paid with yet. It lives in sessionStorage next
// to the cart, so it survives moving around the site, signing in and the trip to Stripe.

import { parseVoucherCode } from './code'

export type VoucherSource = 'manual' | 'qr_scan' | 'dashboard_click'
export interface ChosenVoucher { code: string; source: VoucherSource }

const KEY = 'checkoutVoucher'
/** Carries the new choice (or null), so an open checkout follows it without reading storage. */
export const VOUCHER_CHOSEN_EVENT = 'ct:voucher-chosen'

export function readChosenVoucher(): ChosenVoucher | null {
  try {
    const stored = JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as Partial<ChosenVoucher> | null
    const code = parseVoucherCode(stored?.code)
    return code ? { code, source: stored?.source ?? 'manual' } : null
  } catch {
    return null
  }
}

/** Drops the stored code without telling the checkout, which may still be explaining why. */
export function forgetStoredVoucher(): void {
  try {
    sessionStorage.removeItem(KEY)
  } catch {
    // blocked storage: nothing was kept
  }
}

export function chooseVoucher(voucher: ChosenVoucher | null): void {
  if (voucher) {
    try {
      sessionStorage.setItem(KEY, JSON.stringify(voucher))
    } catch {
      // blocked storage: an open checkout still gets it through the event
    }
  } else {
    forgetStoredVoucher()
  }
  window.dispatchEvent(new CustomEvent(VOUCHER_CHOSEN_EVENT, { detail: voucher }))
}
