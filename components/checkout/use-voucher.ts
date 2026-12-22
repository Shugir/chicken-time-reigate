'use client'

import { useCallback, useEffect, useState } from 'react'
import type { VoucherQuote } from '@/lib/vouchers/checkout'
import type { VoucherRefusal } from '@/lib/vouchers/refusals'
import {
  chooseVoucher, forgetStoredVoucher, readChosenVoucher, VOUCHER_CHOSEN_EVENT, type ChosenVoucher,
} from '@/lib/vouchers/session'

export type VoucherProblem = { error: string } & (VoucherRefusal | { reason: 'unavailable' })
type Outcome = { quote: VoucherQuote; problem: null } | { quote: null; problem: VoucherProblem }

/** Nothing about the basket can change these, and asking again could use up an attempt. */
const FINAL = new Set(['invalid_code', 'not_found', 'wrong_account', 'sign_in_required', 'rate_limited', 'inactive', 'expired', 'used_up'])
/** Still worth keeping for later: after signing in, or once the block lifts. */
const KEEP = new Set(['sign_in_required', 'rate_limited'])

const UNAVAILABLE: Outcome = { quote: null, problem: { reason: 'unavailable', error: 'Could not check that voucher. Please try again.' } }

/**
 * The checkout's voucher: which one is chosen, and what the server says it is worth on the
 * basket as it stands. `basket` is the JSON of the pricing fields of /api/checkout, or null
 * until there is something to price; whenever it changes the voucher is checked again.
 */
export function useVoucher(basket: string | null) {
  // `turn` makes applying the same code twice a new question.
  const [chosen, setChosen] = useState<(ChosenVoucher & { turn: number }) | null>(null)
  const [answer, setAnswer] = useState<{ basket: string; turn: number; outcome: Outcome } | null>(null)

  useEffect(() => {
    const stored = readChosenVoucher()
    // sessionStorage is invisible to the server render, so this can only arrive after mount.
    // eslint-disable-next-line react-hooks/set-state-in-effect -- see note above
    if (stored) setChosen({ ...stored, turn: 0 })
    const onChosen = (e: Event) => {
      const next = (e as CustomEvent<ChosenVoucher | null>).detail
      setChosen((previous) => next && { ...next, turn: (previous?.turn ?? 0) + 1 })
      if (!next) setAnswer(null)
    }
    window.addEventListener(VOUCHER_CHOSEN_EVENT, onChosen)
    return () => window.removeEventListener(VOUCHER_CHOSEN_EVENT, onChosen)
  }, [])

  const current = chosen && answer?.turn === chosen.turn ? answer : null
  const settled = Boolean(current && (current.basket === basket || FINAL.has(current.outcome.problem?.reason ?? '')))
  const checking = Boolean(chosen && basket && !settled)

  useEffect(() => {
    if (!checking || !chosen || !basket) return
    const controller = new AbortController()
    const timer = setTimeout(async () => {
      let outcome = UNAVAILABLE
      try {
        const res = await fetch('/api/vouchers/validate', {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: controller.signal,
          body: JSON.stringify({ ...JSON.parse(basket), voucher_code: chosen.code }),
        })
        const data = await res.json()
        if (res.ok) outcome = { quote: data as VoucherQuote, problem: null }
        else if (data.reason) outcome = { quote: null, problem: data as VoucherProblem }
        else if (data.error) outcome = { quote: null, problem: { reason: 'unavailable', error: data.error } }
      } catch {
        // offline, or a newer basket replaced this check
      }
      if (controller.signal.aborted) return
      const reason = outcome.problem?.reason ?? ''
      if (FINAL.has(reason) && !KEEP.has(reason)) forgetStoredVoucher()
      setAnswer({ basket, turn: chosen.turn, outcome })
    }, 350)
    return () => { clearTimeout(timer); controller.abort() }
  }, [checking, chosen, basket])

  /** The final checkout refused it: someone else used it, or a first-order rule applied. */
  const reject = useCallback((problem: VoucherProblem) => {
    if (chosen && basket) setAnswer({ basket, turn: chosen.turn, outcome: { quote: null, problem } })
  }, [chosen, basket])

  return {
    chosen,
    checking,
    // While a changed basket is checked, the last answer stays up rather than flickering.
    quote: current?.outcome.quote ?? null,
    problem: checking ? null : current?.outcome.problem ?? null,
    apply: chooseVoucher,
    remove: useCallback(() => chooseVoucher(null), []),
    reject,
  }
}
