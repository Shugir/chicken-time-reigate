'use client'

import { useEffect, useRef, useState, type FormEvent } from 'react'
import Link from 'next/link'
import { Loader2 } from 'lucide-react'
import { usePermissions } from '@/components/admin/permissions-provider'
import { Field, inputClass } from '@/components/admin/settings/settings-ui'
import { sendBatch } from '@/components/admin/vouchers/send-batch'
import { Alert, api, Choice, ConfirmDialog, messageOf, primaryButton, ukDay } from '@/components/admin/vouchers/shared'
import { londonToday } from '@/lib/reports/periods'
import { ruleSummary, type Campaign } from '@/lib/vouchers/campaign'
import { formatVoucherCode } from '@/lib/vouchers/code'
import { checkIssueRequest, type BatchSummary, type IssueRequest } from '@/lib/vouchers/issuing'
import type { WalletVoucher } from '@/lib/vouchers/wallet'
import { Card, MoreList, type TabProps } from './parts'

const GROUPS = [
  { id: 'available', title: 'Available', when: (v: WalletVoucher) => `Until ${ukDay(v.expiresAt)}` },
  { id: 'upcoming', title: 'Starting later', when: (v: WalletVoucher) => `From ${ukDay(v.validFrom)}` },
  { id: 'used', title: 'Used', when: () => 'Used' },
  { id: 'expired', title: 'Expired', when: (v: WalletVoucher) => `Expired ${ukDay(v.expiresAt)}` },
] as const

export function VouchersTab({ data, run }: TabProps) {
  const { can } = usePermissions()
  return (
    <>
      {can('Vouchers') ? <GiveVoucher data={data} run={run} /> : <p className="text-sm text-zinc-400">You need the Vouchers permission to give a voucher.</p>}
      {GROUPS.map(({ id, title, when }) => (
        <Card key={id} title={`${title} (${data.wallet[id].length})`}>
          <MoreList items={data.wallet[id]} empty="None.">
            {(v) => (
              <li key={v.id} className="py-2.5 text-sm">
                <p className="font-semibold [overflow-wrap:anywhere]">{v.title}</p>
                <p className="text-xs tabular-nums text-zinc-400">{[formatVoucherCode(v.code), when(v), v.maxUses > 1 && `${v.usesRemaining} of ${v.maxUses} uses left`].filter(Boolean).join(' · ')}</p>
              </li>
            )}
          </MoreList>
        </Card>
      ))}
      <p className="text-xs text-zinc-400">Paused and revoked vouchers are on the Vouchers page.</p>
    </>
  )
}

/** Uses the same API as the Vouchers page, so its checks, record of who issued what and unsubscribe rules all apply. */
function GiveVoucher({ data, run }: TabProps) {
  const { customer } = data
  const [campaigns, setCampaigns] = useState<Campaign[] | null>(null)
  const [loadError, setLoadError] = useState('')
  const [campaignId, setCampaignId] = useState('')
  const [email, setEmail] = useState(false)
  const [validFrom, setValidFrom] = useState(() => londonToday(new Date()))
  const [validUntil, setValidUntil] = useState(() => londonToday(new Date(Date.now() + 30 * 86_400_000)))
  const [error, setError] = useState('')
  const [confirming, setConfirming] = useState<IssueRequest | null>(null)
  const [saving, setSaving] = useState(false)
  /** Pressing again after a lost reply repeats the same request, so it cannot give two vouchers. */
  const attempt = useRef({ form: '', id: '' })

  useEffect(() => {
    let active = true
    api<{ campaigns: Campaign[] }>('campaigns').then(
      (r) => { if (active) setCampaigns(r.campaigns.filter((c) => c.is_active)) },
      (err) => { if (active) setLoadError(messageOf(err)) },
    )
    return () => { active = false }
  }, [])

  const campaign = campaigns?.find((c) => c.id === campaignId)
  const blocked = !customer.email || customer.marketing === 'unsubscribed'
  const emailHint = !customer.email ? 'This customer has no email address.'
    : customer.marketing === 'unsubscribed' ? 'This customer has unsubscribed, so vouchers cannot be emailed to them.'
      : customer.marketing === 'opted_in' ? `Sent straight away to ${customer.email}.`
        : `Sent straight away to ${customer.email}. They have not ticked marketing emails, so only send what they would expect.`

  async function issue(request: IssueRequest) {
    setSaving(true)
    await run(async () => {
      const { batch } = await api<{ batch: BatchSummary }>('batches', 'POST', request)
      attempt.current = { form: '', id: '' }
      setCampaignId(''); setEmail(false)
      if (request.delivery !== 'email') return
      // The voucher is theirs from here on, so a failed email must not read as a failed voucher.
      const sent = await sendBatch(batch.id).catch((err) => ({ ok: false, text: messageOf(err) }))
      if (!sent?.ok) throw new Error(`The voucher is in their wallet, but the email is not confirmed as sent. ${sent?.text ?? ''} You can follow it up on the Vouchers page.`)
    }, request.delivery === 'email' ? 'Voucher added to their wallet and emailed.' : 'Voucher added to their wallet.')
    setSaving(false)
  }

  function submit(e: FormEvent) {
    e.preventDefault()
    if (!campaign) return setError('Choose a voucher campaign.')
    const form = JSON.stringify([campaignId, email, validFrom, validUntil])
    if (attempt.current.form !== form) attempt.current = { form, id: crypto.randomUUID() }
    const checked = checkIssueRequest({
      id: attempt.current.id, name: `${campaign.name} – ${customer.full_name || customer.email || 'customer'}`.slice(0, 80),
      source: { type: 'campaign', id: campaignId }, target: { type: 'customer', userId: customer.id },
      delivery: email ? 'email' : 'wallet', validFrom, validUntil,
    }, new Date())
    if (!checked.ok) return setError(checked.error)
    setError('')
    if (email) setConfirming(checked.value)
    else void issue(checked.value)
  }

  return (
    <Card title="Give a voucher">
      {loadError ? <Alert>{loadError}</Alert> : campaigns?.length === 0 ? (
        <p className="text-sm text-zinc-400">There are no active campaigns. <Link href="/admin/vouchers" className="font-semibold text-white underline">Create one on the Vouchers page</Link>.</p>
      ) : (
        <form onSubmit={submit} noValidate>
          <fieldset disabled={!!data.locked || saving || !campaigns} className="space-y-4">
            <legend className="sr-only">Give a voucher</legend>
            <Field id="voucher-campaign" label="Campaign" hint={campaign && ruleSummary(campaign)}>
              <select id="voucher-campaign" className={inputClass} value={campaignId} onChange={(e) => { setCampaignId(e.target.value); setError('') }}>
                <option value="">{campaigns ? 'Choose a campaign' : 'Loading campaigns…'}</option>
                {campaigns?.map((c) => <option key={c.id} value={c.id}>{c.name} – {c.customer_title}</option>)}
              </select>
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field id="voucher-from" label="First day"><input id="voucher-from" type="date" className={inputClass} value={validFrom} onChange={(e) => setValidFrom(e.target.value)} /></Field>
              <Field id="voucher-until" label="Last day"><input id="voucher-until" type="date" className={inputClass} value={validUntil} min={validFrom} onChange={(e) => setValidUntil(e.target.value)} /></Field>
            </div>
            <Choice type="checkbox" name="voucher-email" title="Email it to them too" hint={emailHint} checked={email && !blocked} disabled={blocked} onChange={() => setEmail(!email)} />
            {error && <Alert>{error}</Alert>}
            <button type="submit" className={primaryButton}>{saving && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}{email ? 'Give and email voucher' : 'Give voucher'}</button>
          </fieldset>
        </form>
      )}
      {confirming && (
        <ConfirmDialog danger={false} title="Give and email now?" confirmLabel="Give and email" onClose={() => setConfirming(null)} onConfirm={() => issue(confirming)}>
          <p><strong className="text-white">{campaign?.customer_title}</strong> goes into their wallet and is emailed to <span className="[overflow-wrap:anywhere]">{customer.email}</span>. An email cannot be taken back.</p>
        </ConfirmDialog>
      )}
    </Card>
  )
}
