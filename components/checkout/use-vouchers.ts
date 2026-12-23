'use client'

import { useCallback, useEffect, useState } from 'react'
import type { VoucherQuote } from '@/lib/vouchers/checkout'
import type { VoucherRefusal } from '@/lib/vouchers/refusals'
import {
  addVoucher, forgetStoredVouchers, MAX_VOUCHERS_PER_ORDER, readChosenVouchers, removeVoucher, VOUCHERS_CHOSEN_EVENT,
  type ChosenVoucher, type VouchersChosen,
} from '@/lib/vouchers/session'

export type VoucherProblem = { error: string } & (VoucherRefusal | { reason: 'unavailable' })
type Outcome = { quote: VoucherQuote; problem: null } | { quote: null; problem: VoucherProblem }
/** A voucher on this order, with what it is worth or what is wrong with it. Neither while it is first checked. */
export type CheckoutVoucher = ChosenVoucher & { quote: VoucherQuote | null; problem: VoucherProblem | null }

/** Nothing about the basket can change these, and asking again could use up an attempt. */
const FINAL = new Set(['invalid_code', 'not_found', 'wrong_account', 'sign_in_required', 'rate_limited', 'inactive', 'expired', 'used_up'])
/** Still worth keeping for later: after signing in, or once the block lifts. */
const KEEP = new Set(['sign_in_required', 'rate_limited'])

const unavailable = (error = 'Could not check that voucher. Please try again.'): Outcome => ({ quote: null, problem: { reason: 'unavailable', error } })
const outcomeOf = (result: { valid?: boolean; reason?: string } | undefined): Outcome =>
  !result ? unavailable() : result.valid ? { quote: result as VoucherQuote, problem: null } : { quote: null, problem: result as VoucherProblem }

/**
 * The checkout's vouchers: which are chosen, and what the server says each is worth on the
 * basket as it stands, together with the others. `basket` is the JSON of the pricing fields of
 * /api/checkout, or null until there is something to price; whenever it or the choice
 * changes, they are all checked again.
 */
export function useVouchers(basket: string | null) {
  // `turn` makes adding the same code twice a new question.
  const [{ chosen, turn }, setChoice] = useState<{ chosen: ChosenVoucher[]; turn: number }>({ chosen: [], turn: 0 })
  /** Refusals not worth asking about again: ever, or while the basket is still `basket`. */
  const [refused, setRefused] = useState<Record<string, { problem: VoucherProblem; basket: string | null }>>({})
  const [answer, setAnswer] = useState<{ basket: string; asked: string; turn: number; outcomes: Record<string, Outcome> } | null>(null)

  useEffect(() => {
    const stored = readChosenVouchers()
    // sessionStorage is invisible to the server render, so this can only arrive after mount.
    // eslint-disable-next-line react-hooks/set-state-in-effect -- see note above
    if (stored.length > 0) setChoice({ chosen: stored, turn: 0 })
    const onChosen = (e: Event) => {
      const { vouchers, added } = (e as CustomEvent<VouchersChosen>).detail
      setChoice((previous) => ({ chosen: vouchers, turn: previous.turn + (added ? 1 : 0) }))
      // Whatever changed may be what was in the way, so only the final refusals stand.
      setRefused((all) => Object.fromEntries(Object.entries(all).filter(([code, r]) => code !== added && r.basket === null)))
    }
    window.addEventListener(VOUCHERS_CHOSEN_EVENT, onChosen)
    return () => window.removeEventListener(VOUCHERS_CHOSEN_EVENT, onChosen)
  }, [])

  const refusalOf = (code: string) => {
    const known = refused[code]
    return known && (known.basket === null || known.basket === basket) ? known.problem : null
  }
  const asked = chosen.filter((v) => !refusalOf(v.code)).map((v) => v.code).join(',')
  const settled = answer?.basket === basket && answer?.asked === asked && answer?.turn === turn
  const checking = Boolean(asked && basket && !settled)

  /** Keeps a refusal that is not to be asked about again, and drops the code from storage if it is dead. */
  const settle = useCallback((code: string, problem: VoucherProblem, forBasket: string | null) => {
    if (FINAL.has(problem.reason) && !KEEP.has(problem.reason)) forgetStoredVouchers(code)
    setRefused((all) => ({ ...all, [code]: { problem, basket: FINAL.has(problem.reason) ? null : forBasket } }))
  }, [])

  useEffect(() => {
    if (!checking || !basket) return
    const controller = new AbortController()
    const codes = asked.split(',')
    const timer = setTimeout(async () => {
      let outcomes: Record<string, Outcome> = Object.fromEntries(codes.map((code) => [code, unavailable()]))
      try {
        const res = await fetch('/api/vouchers/validate', {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: controller.signal,
          body: JSON.stringify({ ...JSON.parse(basket), vouchers: codes.map((code) => ({ code })) }),
        })
        const data = await res.json()
        outcomes = Object.fromEntries(codes.map((code) => [
          code, res.ok ? outcomeOf(data.vouchers?.find((v: { code?: string }) => v.code === code)) : unavailable(data.error),
        ]))
      } catch {
        // offline, or a newer basket replaced this check
      }
      if (controller.signal.aborted) return
      const final = codes.filter((code) => FINAL.has(outcomes[code].problem?.reason ?? ''))
      for (const code of final) settle(code, outcomes[code].problem!, null)
      // The others were already priced without the refused ones, so there is nothing more to ask.
      setAnswer({ basket, asked: codes.filter((code) => !final.includes(code)).join(','), turn, outcomes })
    }, 350)
    return () => { clearTimeout(timer); controller.abort() }
  }, [checking, asked, basket, turn, settle])

  /** The final checkout refused one: someone else used it, or a first-order rule applied. */
  const reject = useCallback(({ voucher_code, ...problem }: VoucherProblem & { voucher_code?: string }) => {
    const code = voucher_code ?? chosen[0]?.code
    if (code) settle(code, problem as VoucherProblem, basket)
  }, [chosen, basket, settle])

  const vouchers: CheckoutVoucher[] = chosen.map((v) => {
    const refusal = refusalOf(v.code)
    if (refusal) return { ...v, quote: null, problem: refusal }
    const outcome = answer?.outcomes[v.code]
    // While a changed basket is checked, the last saving stays up rather than flickering.
    return { ...v, quote: outcome?.quote ?? null, problem: checking ? null : outcome?.problem ?? null }
  })
  const dead = vouchers.filter((v) => v.problem && FINAL.has(v.problem.reason) && !KEEP.has(v.problem.reason)).length

  return {
    vouchers, checking,
    /** Refused codes that can never work do not take up a place. */
    full: chosen.length - dead >= MAX_VOUCHERS_PER_ORDER,
    apply: addVoucher, remove: removeVoucher, reject,
  }
}
