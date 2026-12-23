'use client'

import { useState, type FormEvent } from 'react'
import toast from 'react-hot-toast'
import { Ban, CalendarPlus, Loader2, Pause, Play, Plus, Search } from 'lucide-react'
import { inputClass, StatusBadge, type Tone } from '@/components/admin/settings/settings-ui'
import { pounds, ruleSummary } from '@/lib/vouchers/campaign'
import { formatVoucherCode } from '@/lib/vouchers/code'
import { liveHolds, liveStatus, type InspectedVoucher, type LiveStatus, type Redemption, type VoucherAction, type VoucherCustomer } from '@/lib/vouchers/inspect'
import { DeleteButton, DeleteDialog } from './DeleteDialog'
import { Alert, api, ConfirmDialog, dangerButton, Empty, messageOf, plural, primaryButton, quietButton, ukDay, ukTime } from './shared'

const STATUS: Record<LiveStatus, { label: string; tone: Tone }> = {
  active: { label: 'Active', tone: 'good' }, in_checkout: { label: 'In a checkout', tone: 'warn' }, upcoming: { label: 'Not started', tone: 'neutral' },
  paused: { label: 'Paused', tone: 'warn' }, expired: { label: 'Expired', tone: 'neutral' }, used: { label: 'Used', tone: 'neutral' }, revoked: { label: 'Revoked', tone: 'bad' },
}
const DONE: Record<VoucherAction, string> = {
  extend: 'Expiry extended by 7 days', add_use: 'One use added', pause: 'Voucher paused', resume: 'Voucher resumed', revoke: 'Voucher revoked',
}

export function InspectorTab({ canDelete, onDeleted }: { canDelete: boolean; onDeleted: () => Promise<void> }) {
  const [q, setQ] = useState('')
  const [searching, setSearching] = useState(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState<{ q: string; at: number; vouchers: InspectedVoucher[]; customers: VoucherCustomer[] } | null>(null)

  async function search(e: FormEvent) {
    e.preventDefault()
    setSearching(true)
    setError('')
    try {
      const found = await api<{ vouchers: InspectedVoucher[]; customers: VoucherCustomer[] }>('lookup', 'POST', { q })
      setResult({ q: q.trim(), at: Date.now(), ...found })
    } catch (err) {
      setError(messageOf(err))
      setResult(null)
    } finally {
      setSearching(false)
    }
  }
  const changed = (voucher: InspectedVoucher) =>
    setResult((r) => r && { ...r, at: Date.now(), vouchers: r.vouchers.map((v) => (v.id === voucher.id ? voucher : v)) })

  async function removed(id: string) {
    setResult((r) => r && { ...r, vouchers: r.vouchers.filter((v) => v.id !== id) })
    await onDeleted()
  }

  return (
    <div className="space-y-5">
      <form onSubmit={search} role="search" className="space-y-1.5">
        <label htmlFor="voucher-lookup" className="text-sm font-semibold text-zinc-200">Find a voucher</label>
        <div className="flex gap-2">
          <input id="voucher-lookup" type="search" autoComplete="off" className={`${inputClass} min-w-0`} value={q} onChange={(e) => setQ(e.target.value)} aria-describedby="voucher-lookup-hint" />
          <button type="submit" className={`${primaryButton} shrink-0`} disabled={searching}>
            {searching ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Search className="h-4 w-4" aria-hidden="true" />}Look up
          </button>
        </div>
        <p id="voucher-lookup-hint" className="text-xs text-zinc-400">12-digit code with or without hyphens, customer email or name, or UK phone number.</p>
      </form>

      <div aria-live="polite" className="space-y-3">
        {error && <Alert>{error}</Alert>}
        {result && result.vouchers.length === 0 && (
          <Empty>{result.customers.length > 0 ? `${result.customers.length === 1 ? result.customers[0].full_name || result.customers[0].email : 'Those customers'} found, but with no vouchers.` : `No voucher or customer matches “${result.q}”.`}</Empty>
        )}
        {!!result?.vouchers.length && <p className="text-sm tabular-nums text-zinc-400">{plural(result.vouchers.length, 'voucher')} found</p>}
      </div>
      {!!result?.vouchers.length && (
        <ul className="space-y-3" aria-label="Vouchers found">
          {result.vouchers.map((v) => <VoucherCard key={v.id} voucher={v} now={result.at} open={result.vouchers.length === 1} onChanged={changed} canDelete={canDelete} onDeleted={() => removed(v.id)} />)}
        </ul>
      )}
    </div>
  )
}

function redemptionText(r: Redemption, now: number): string {
  if (r.state === 'redeemed') return 'Used'
  if (r.state === 'refunded') return 'Given back'
  if (r.state === 'released') return 'Released, not used'
  return Date.parse(r.reserved_until) >= now ? `Held until ${ukTime(r.reserved_until)}` : 'Hold ran out'
}

function VoucherCard({ voucher: v, now, open, onChanged, canDelete, onDeleted }: {
  voucher: InspectedVoucher; now: number; open: boolean; onChanged: (v: InspectedVoucher) => void; canDelete: boolean; onDeleted: () => Promise<void>
}) {
  const [busy, setBusy] = useState<VoucherAction | null>(null)
  const [revoking, setRevoking] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const status = STATUS[liveStatus(v, now)]
  const holds = liveHolds(v, now)
  const code = formatVoucherCode(v.code)
  const uses = [...v.voucher_redemptions].sort((a, b) => b.created_at.localeCompare(a.created_at))

  async function act(action: VoucherAction) {
    const { voucher } = await api<{ voucher: InspectedVoucher }>(v.code, 'PATCH', { action })
    onChanged(voucher)
    toast.success(DONE[action])
  }
  const run = (action: VoucherAction) => async () => {
    setBusy(action)
    try { await act(action) } catch (err) { toast.error(messageOf(err)) } finally { setBusy(null) }
  }

  const facts: [string, string][] = [
    ['Owner', v.owner ? [v.owner.full_name, v.owner.email, v.owner.phone].filter(Boolean).join(' · ') : v.assigned_user_id ? 'Account closed' : 'Nobody. Anyone with the code can use it'],
    ['Uses', `${v.uses_count} of ${v.max_uses} used${holds ? `, ${holds} held in a checkout` : ''}`],
    ['Valid', `${ukDay(v.valid_from)} to ${ukDay(v.expires_at)}`],
    ['Issued', `${ukDay(v.created_at)}${v.voucher_batches ? ` in “${v.voucher_batches.batch_name}”` : ''}`],
  ]
  return (
    <li className="rounded-xl border border-white/8 bg-[#171515] p-4 sm:p-5">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <h3 className="font-mono text-lg font-bold tracking-wide tabular-nums">{code}</h3>
        <StatusBadge tone={status.tone}>{status.label}</StatusBadge>
      </div>
      <p className="mt-1 break-words font-semibold">{v.voucher_campaigns.customer_title} <span className="font-normal text-zinc-400">({v.voucher_campaigns.name})</span></p>
      <p className="text-xs tabular-nums text-zinc-400">{ruleSummary({ ...v.voucher_campaigns, default_max_uses: 1 })}</p>

      <dl className="mt-4 grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
        {facts.map(([term, value]) => <div key={term} className="min-w-0"><dt className="text-xs text-zinc-400">{term}</dt><dd className="break-words tabular-nums">{value}</dd></div>)}
      </dl>

      <details open={open} className="mt-4 border-t border-white/8 pt-1">
        <summary className="min-h-11 cursor-pointer content-center text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-red">Orders ({uses.length})</summary>
        {uses.length === 0 ? <p className="pb-2 text-sm text-zinc-400">Not used on any order.</p> : (
          <ul className="divide-y divide-white/8 text-sm">
            {uses.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2.5">
                <span className="font-mono font-bold">{r.orders ? `#${r.orders.short_ref.toUpperCase()}` : 'No order'}</span>
                <span className="min-w-0 flex-1 text-zinc-300">{redemptionText(r, now)}</span>
                <span className="text-xs tabular-nums text-zinc-400">{ukTime(r.redeemed_at ?? r.created_at)}</span>
                <span className="tabular-nums">−{pounds(r.discount_pence)}{r.orders && <span className="text-zinc-400"> off, order total £{Number(r.orders.total_amount).toFixed(2)}</span>}</span>
              </li>
            ))}
          </ul>
        )}
      </details>

      {v.status === 'revoked' && <p className="mt-3 text-sm text-zinc-400">Revoked for good. Issue a new voucher if the customer still needs one.</p>}
      {(v.status !== 'revoked' || canDelete) && (
        <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label={`Actions for ${code}`}>
          {v.status !== 'revoked' && <>
          <button type="button" className={quietButton} disabled={!!busy} onClick={run('extend')}><CalendarPlus className="h-4 w-4" aria-hidden="true" />+7 days</button>
          <button type="button" className={quietButton} disabled={!!busy} onClick={run('add_use')}><Plus className="h-4 w-4" aria-hidden="true" />+1 use</button>
          {v.status === 'paused'
            ? <button type="button" className={quietButton} disabled={!!busy} onClick={run('resume')}><Play className="h-4 w-4" aria-hidden="true" />Resume</button>
            : <button type="button" className={quietButton} disabled={!!busy} onClick={run('pause')}><Pause className="h-4 w-4" aria-hidden="true" />Pause</button>}
          <button type="button" className={dangerButton} disabled={!!busy} onClick={() => setRevoking(true)}><Ban className="h-4 w-4" aria-hidden="true" />Revoke</button>
          </>}
          {canDelete && <DeleteButton name={code} disabled={!!busy} onClick={() => setDeleting(true)} />}
        </div>
      )}
      {revoking && (
        <ConfirmDialog title={`Revoke ${code}?`} confirmLabel="Revoke voucher" onConfirm={() => act('revoke')} onClose={() => setRevoking(false)}>
          <p>The code stops working straight away. This cannot be undone. To stop it for a while, pause it instead.</p>
        </ConfirmDialog>
      )}
      {deleting && <DeleteDialog target={{ kind: 'voucher', ref: v.code, name: code }} onDeleted={onDeleted} onClose={() => setDeleting(false)} />}
    </li>
  )
}
