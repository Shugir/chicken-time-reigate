'use client'

import { useState, type FormEvent } from 'react'
import { Loader2 } from 'lucide-react'
import { usePermissions } from '@/components/admin/permissions-provider'
import { Field, inputClass } from '@/components/admin/settings/settings-ui'
import { primaryButton, quietButton, request, Segmented, ukTime } from '@/components/admin/vouchers/shared'
import { REASON_MAX } from '@/lib/customers/console'
import { Card, MoreList, type TabProps } from './parts'

const LEDGER_LABEL: Record<string, string> = {
  earn: 'Earned', redeem: 'Redeemed', reward_redeem: 'Reward', admin_credit: 'Added by staff', admin_debit: 'Removed by staff',
}

export function LoyaltyTab({ data, run }: TabProps) {
  const { can } = usePermissions()
  const { customer: c } = data
  return (
    <>
      <Card title="Balance">
        <dl className="grid grid-cols-3 gap-3 text-sm">
          <div><dt className="text-xs text-zinc-400">Points</dt><dd className="text-xl font-bold tabular-nums text-brand-yellow">{c.loyalty_points.toLocaleString('en-GB')}</dd></div>
          <div><dt className="text-xs text-zinc-400">Lifetime points</dt><dd className="text-xl font-bold tabular-nums">{c.lifetime_points.toLocaleString('en-GB')}</dd></div>
          <div className="min-w-0"><dt className="text-xs text-zinc-400">Tier</dt><dd className="break-words text-xl font-bold text-brand-yellow">{c.tier_name ?? 'None'}</dd></div>
        </dl>
      </Card>
      {can('Loyalty')
        ? <><PointsForm data={data} run={run} /><TierForm data={data} run={run} /></>
        : <p className="text-sm text-zinc-400">You need the Loyalty Points permission to change points or the tier.</p>}
      <Card title="Points history">
        <MoreList items={data.ledger} empty="No points earned or spent yet.">
          {(entry) => (
            <li key={entry.id} className="flex items-start justify-between gap-3 py-2.5 text-sm">
              <span className="min-w-0">
                <span className="block text-zinc-200 [overflow-wrap:anywhere]">{entry.note || (LEDGER_LABEL[entry.type] ?? entry.type)}</span>
                <span className="block text-xs tabular-nums text-zinc-400">
                  {[LEDGER_LABEL[entry.type] ?? entry.type, entry.order_id && `#${entry.order_id.slice(-6).toUpperCase()}`, ukTime(entry.created_at)].filter(Boolean).join(' · ')}
                </span>
              </span>
              <span className={`shrink-0 font-bold tabular-nums ${entry.points < 0 ? 'text-zinc-300' : 'text-brand-yellow'}`}>{entry.points > 0 && '+'}{entry.points.toLocaleString('en-GB')}</span>
            </li>
          )}
        </MoreList>
      </Card>
    </>
  )
}

function PointsForm({ data, run }: TabProps) {
  const [way, setWay] = useState<'add' | 'deduct'>('add')
  const [amount, setAmount] = useState('')
  const [reason, setReason] = useState('')
  const [saving, setSaving] = useState(false)
  const points = /^\d{1,6}$/.test(amount) ? Number(amount) : 0

  async function save(e: FormEvent) {
    e.preventDefault()
    setSaving(true)
    const done = await run(() => request(`/api/admin/customers/${data.customer.id}/points`, 'POST', { delta: way === 'add' ? points : -points, reason }),
      way === 'add' ? 'Points added.' : 'Points removed.')
    if (done) { setAmount(''); setReason('') }
    setSaving(false)
  }

  return (
    <Card title="Add or deduct points">
      <form onSubmit={save} data-unsaved={!!(amount || reason)}>
        <fieldset disabled={!!data.locked || saving} className="space-y-4">
          <legend className="sr-only">Add or deduct points</legend>
          <Segmented label="Add or deduct" options={[{ id: 'add', label: 'Add' }, { id: 'deduct', label: 'Deduct' }]} value={way} onChange={setWay} />
          <div className="grid gap-4 sm:grid-cols-[8rem_minmax(0,1fr)]">
            <Field id="points-amount" label="Points"><input id="points-amount" inputMode="numeric" className={inputClass} value={amount} maxLength={6} onChange={(e) => setAmount(e.target.value.trim())} /></Field>
            <Field id="points-reason" label="Reason" hint="The customer sees this in their points history.">
              <input id="points-reason" className={inputClass} value={reason} maxLength={REASON_MAX} aria-describedby="points-reason-hint" onChange={(e) => setReason(e.target.value)} />
            </Field>
          </div>
          {way === 'deduct' && points > data.customer.loyalty_points && <p className="text-sm text-amber-200">They only have {data.customer.loyalty_points.toLocaleString('en-GB')}, so the balance will go to zero.</p>}
          <button type="submit" className={primaryButton} disabled={!points || !reason.trim() || saving}>
            {saving && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}{way === 'add' ? 'Add points' : 'Deduct points'}
          </button>
        </fieldset>
      </form>
    </Card>
  )
}

function TierForm({ data, run }: TabProps) {
  const { tier_id, tier_is_manual } = data.customer
  const saved = tier_is_manual && tier_id ? tier_id : 'auto'
  const [chosen, setChosen] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const value = chosen ?? saved

  async function save(e: FormEvent) {
    e.preventDefault()
    setSaving(true)
    if (await run(() => request(`/api/admin/customers/${data.customer.id}`, 'PATCH', { tier: value }), 'Tier saved.')) setChosen(null)
    setSaving(false)
  }

  return (
    <Card title="Loyalty tier">
      <form onSubmit={save} data-unsaved={value !== saved}>
        <fieldset disabled={!!data.locked || saving} className="space-y-4">
          <legend className="sr-only">Loyalty tier</legend>
          <Field id="customer-tier" label="Tier" hint="A tier you choose stays, whatever they earn, until you go back to following points.">
            <select id="customer-tier" className={inputClass} value={value} aria-describedby="customer-tier-hint" onChange={(e) => setChosen(e.target.value)}>
              <option value="auto">Follow lifetime points</option>
              {data.tiers.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
          </Field>
          <button type="submit" className={quietButton} disabled={value === saved || saving}>{saving && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}Save tier</button>
        </fieldset>
      </form>
    </Card>
  )
}
