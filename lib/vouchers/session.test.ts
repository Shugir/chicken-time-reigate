import { beforeEach, describe, expect, it, vi } from 'vitest'
import { addVoucher, forgetStoredVouchers, readChosenVouchers, removeVoucher, VOUCHERS_CHOSEN_EVENT, type VouchersChosen } from './session'

const [A, B, C, D] = ['000000000018', '000000000026', '000000000034', '000000000042']
let store: Record<string, string>
let told: VouchersChosen[]

beforeEach(() => {
  store = {}; told = []
  vi.stubGlobal('sessionStorage', {
    getItem: (k: string) => store[k] ?? null, setItem: (k: string, v: string) => { store[k] = v }, removeItem: (k: string) => { delete store[k] },
  })
  const target = new EventTarget()
  target.addEventListener(VOUCHERS_CHOSEN_EVENT, (e) => told.push((e as CustomEvent<VouchersChosen>).detail))
  vi.stubGlobal('window', target)
})
const codes = () => readChosenVouchers().map((v) => v.code)

describe('chosen vouchers', () => {
  it('adds up to three, each once, and tells an open checkout', () => {
    expect([A, B, A, C, D].map((code) => addVoucher({ code, source: 'manual' }))).toEqual([true, true, true, true, false])
    expect(codes()).toEqual([A, B, C])
    expect(told.at(-1)).toEqual({ vouchers: readChosenVouchers(), added: C })
    // Adding one again is a new question, even with a full order.
    expect(addVoucher({ code: B, source: 'qr_scan' })).toBe(true)
    expect(readChosenVouchers()[1]).toEqual({ code: B, source: 'qr_scan' })
  })

  it('removes one and keeps the rest', () => {
    for (const code of [A, B]) addVoucher({ code, source: 'manual' })
    removeVoucher(A)
    expect(told.at(-1)).toEqual({ vouchers: [{ code: B, source: 'manual' }], added: null })
    forgetStoredVouchers(B)
    expect([codes(), store]).toEqual([[], {}])
  })

  it('reads the single voucher an older page stored, and ignores rubbish', () => {
    store.checkoutVoucher = JSON.stringify({ code: A, source: 'qr_scan' })
    expect(readChosenVouchers()).toEqual([{ code: A, source: 'qr_scan' }])
    for (const bad of ['nope', 'null', '[null, 4, {"code":"000000000019"}]']) {
      store.checkoutVoucher = bad
      expect(codes()).toEqual([])
    }
  })
})
