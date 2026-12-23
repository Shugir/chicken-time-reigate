'use client'

import { useEffect, useState, type FormEvent } from 'react'
import { Loader2 } from 'lucide-react'
import toast from 'react-hot-toast'
import {
  MAX_LOYALTY_RATE, moneyOffPoints, pointsEarnedFor, validateLoyaltyRates, type LoyaltyRates,
} from '@/lib/loyalty/rates'

interface RateChange extends LoyaltyRates {
  id: number
  updated_at: string
  updated_by: string | null
}

interface Tier { id: string; name: string; multiplier: number | string }

const EXAMPLE_ORDER = 20
const EXAMPLE_REWARD = 5

const FIELDS = [
  { key: 'points_per_pound_earned', label: 'Points earned per £1 spent', hint: 'On food, before discounts, then multiplied by the customer’s tier.' },
  { key: 'points_per_pound_spent', label: 'Points deducted per £1 redeemed', hint: 'Sets what every money-off reward costs.' },
] as const

const when = (iso: string) =>
  new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/London' })

const points = (n: number) => `${n.toLocaleString('en-GB')} pts`

/** Both loyalty rates, with worked examples and the record of who changed them. */
export default function LoyaltyRatesCard({ onRates }: { onRates: (rates: LoyaltyRates) => void }) {
  const [history, setHistory] = useState<RateChange[] | null>(null)
  const [tiers, setTiers]     = useState<Tier[]>([])
  const [form, setForm]       = useState({ points_per_pound_earned: '', points_per_pound_spent: '' })
  const [failed, setFailed]   = useState(false)
  const [saving, setSaving]   = useState(false)
  const [attempt, setAttempt] = useState(0)

  function show(data: { rates: LoyaltyRates; history: RateChange[] }) {
    setHistory(data.history)
    setForm({
      points_per_pound_earned: String(data.rates.points_per_pound_earned),
      points_per_pound_spent:  String(data.rates.points_per_pound_spent),
    })
    onRates(data.rates)
  }

  useEffect(() => {
    fetch('/api/admin/loyalty/rates')
      .then(async (r) => { if (!r.ok) throw new Error(); show(await r.json()) })
      .catch(() => setFailed(true))
    fetch('/api/admin/loyalty/tiers').then((r) => (r.ok ? r.json() : [])).then(setTiers).catch(() => {})
    // `show` only sets state, so it does not need to be a dependency.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt])

  if (failed) {
    return (
      <section aria-label="Point rates" className="mb-8 rounded-2xl border border-zinc-800 bg-zinc-900 p-5">
        <p role="alert" className="text-sm text-zinc-300">The point rates could not be loaded.</p>
        <button
          type="button"
          onClick={() => { setFailed(false); setAttempt((n) => n + 1) }}
          className="mt-3 rounded-lg border border-zinc-700 px-4 py-2.5 text-sm font-medium text-zinc-300 transition-colors hover:bg-zinc-800 hover:text-white"
        >
          Try again
        </button>
      </section>
    )
  }

  if (!history) {
    return <div aria-label="Loading point rates" className="mb-8 h-56 animate-pulse rounded-2xl bg-zinc-900 motion-reduce:animate-none" />
  }

  const current = history[0]
  // Number('') is 0, which the check refuses like any other zero.
  const parsed = validateLoyaltyRates({
    points_per_pound_earned: Number(form.points_per_pound_earned),
    points_per_pound_spent:  Number(form.points_per_pound_spent),
  })
  const changed = parsed.ok && FIELDS.some(({ key }) => parsed.value[key] !== current[key])

  async function save(e: FormEvent) {
    e.preventDefault()
    if (!parsed.ok || !changed) return
    setSaving(true)
    try {
      const res = await fetch('/api/admin/loyalty/rates', {
        method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(parsed.value),
      })
      const data = await res.json()
      if (!res.ok) { toast.error(data.error ?? 'The rates could not be saved.'); return }
      show(data)
      toast.success('Point rates saved')
    } catch {
      toast.error('The rates could not be saved. Please try again.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <section aria-labelledby="point-rates" className="mb-8 rounded-2xl border border-zinc-800 bg-zinc-900 p-5">
      <h2 id="point-rates" className="text-base font-bold text-white">Point rates</h2>

      <form onSubmit={save} noValidate className="mt-4 grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:gap-8">
        <div className="space-y-4">
          {FIELDS.map(({ key, label, hint }) => (
            <div key={key}>
              <label htmlFor={key} className="mb-1.5 block text-sm font-medium text-zinc-300">{label}</label>
              <input
                id={key}
                type="number" inputMode="numeric" min={1} max={MAX_LOYALTY_RATE} step={1} required
                value={form[key]}
                onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))}
                aria-describedby={`${key}-hint${parsed.ok ? '' : ' rates-error'}`}
                className="w-full rounded-lg border border-zinc-700 bg-zinc-800 px-3 py-2.5 text-sm tabular-nums text-white focus:outline-none focus:ring-2 focus:ring-brand-red sm:max-w-48"
              />
              <p id={`${key}-hint`} className="mt-1 text-xs text-zinc-400">{hint}</p>
            </div>
          ))}
        </div>

        <div className="flex flex-col gap-4">
          <div aria-live="polite" className="rounded-xl border border-zinc-800 bg-zinc-950/60 p-4 text-sm tabular-nums text-zinc-300">
            {parsed.ok ? (
              <>
                <p data-testid="rates-example" className="font-semibold text-amber-400">
                  £{EXAMPLE_ORDER} order = {points(pointsEarnedFor(EXAMPLE_ORDER, parsed.value))}; £{EXAMPLE_REWARD} reward = {points(moneyOffPoints(EXAMPLE_REWARD, parsed.value))}
                </p>
                {tiers.length > 0 && (
                  <p className="mt-2 text-xs text-zinc-400">
                    £{EXAMPLE_ORDER} order by tier: {tiers.map((t) => `${t.name} ${points(pointsEarnedFor(EXAMPLE_ORDER, parsed.value, Number(t.multiplier)))}`).join(' · ')}
                  </p>
                )}
              </>
            ) : (
              <p id="rates-error" className="text-red-400">{parsed.error}</p>
            )}
          </div>
          <p className="text-xs text-zinc-400">
            New rates apply to new orders straight away. Points already earned do not change. Percentage, free delivery
            and free item rewards keep the cost set in Promotions.
          </p>
          <button
            type="submit"
            disabled={saving || !changed}
            className="flex min-h-11 items-center justify-center gap-2 self-start rounded-lg bg-brand-red px-5 text-sm font-semibold text-white transition-colors hover:bg-red-600 disabled:opacity-50"
          >
            {saving && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
            Save rates
          </button>
        </div>
      </form>

      <details className="mt-5 border-t border-zinc-800 pt-4 text-xs text-zinc-400">
        <summary className="cursor-pointer break-words">
          {current.updated_by ? `Last changed by ${current.updated_by}, ${when(current.updated_at)}` : 'Starting rates, not changed yet'}
        </summary>
        <ul className="mt-3 space-y-2 tabular-nums">
          {history.map((h) => (
            <li key={h.id} className="break-words">
              {when(h.updated_at)}: {h.points_per_pound_earned.toLocaleString('en-GB')} earned, {h.points_per_pound_spent.toLocaleString('en-GB')} deducted per £1, by {h.updated_by ?? 'the system'}
            </li>
          ))}
        </ul>
      </details>
    </section>
  )
}
