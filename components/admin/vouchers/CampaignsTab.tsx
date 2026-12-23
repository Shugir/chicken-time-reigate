'use client'

import { useState } from 'react'
import toast from 'react-hot-toast'
import { Gift, Loader2, Pencil, Plus, Send } from 'lucide-react'
import { inputClass, StatusBadge, Switch } from '@/components/admin/settings/settings-ui'
import { OFFER_TYPES, pounds, ruleSummary, type Campaign } from '@/lib/vouchers/campaign'
import { freeItemIds } from '@/lib/vouchers/evaluate'
import { CampaignEditor } from './CampaignEditor'
import { DeleteButton, DeleteDialog, type Deleting } from './DeleteDialog'
import { Alert, api, Empty, messageOf, plural, primaryButton, quietButton, Skeleton } from './shared'

export interface Catalogue {
  deals: { id: string; name: string; price: number | string; is_active: boolean }[]
  items: { id: string; name: string; category: string | null; price: number | string; is_available: boolean }[]
}

function offerText(c: Campaign, { deals, items }: Catalogue): string {
  const value = c.discount_pence ? `${pounds(c.discount_pence)} off` : `${Number(c.discount_percent)}% off`
  const names = (ids: string[], from: { id: string; name: string }[], gone: string) => ids.map((id) => from.find((x) => x.id === id)?.name ?? gone)
  const some = (all: string[]) => (all.length > 3 ? `${all.slice(0, 2).join(', ')} or ${all.length - 2} more` : all.join(' or '))
  const dealNames = names(c.applicable_deal_ids, deals, 'a removed deal')
  const itemNames = names(c.offer_type === 'free_item' ? freeItemIds(c) : c.applicable_item_ids, items, 'an item no longer on the menu')
  const targets = some([...dealNames, ...itemNames])
  switch (c.offer_type) {
    case 'fixed_cart':
    case 'percent_cart': return `${value} ${targets || 'the order'}`
    case 'deal_fixed':
    case 'deal_percent': return `${value} ${targets}`
    case 'free_item': return `Free ${some(itemNames)}${dealNames.length > 0 ? ` with ${some(dealNames)}` : ''}`
    case 'free_delivery': return `Free delivery${targets && ` with ${targets}`}`
  }
}

export function CampaignsTab({ campaigns, catalogue, error, signupDays, reload, onIssue, canDelete, onDeleted }: {
  campaigns: Campaign[] | null
  catalogue: Catalogue
  error: string
  signupDays: number
  reload: () => Promise<void>
  onIssue: (campaignId: string) => void
  canDelete: boolean
  onDeleted: () => Promise<void>
}) {
  const [editing, setEditing] = useState<Campaign | 'new' | null>(null)
  const [deleting, setDeleting] = useState<Deleting | null>(null)
  const [busyId, setBusyId] = useState('')

  if (editing) {
    return <CampaignEditor campaign={editing === 'new' ? null : editing} catalogue={catalogue} onClose={() => setEditing(null)}
      onSaved={async () => { setEditing(null); await reload() }} />
  }

  async function toggle(c: Campaign) {
    setBusyId(c.id)
    try {
      await api(`campaigns/${c.id}`, 'PATCH', { is_active: !c.is_active })
      await reload()
    } catch (err) {
      toast.error(messageOf(err))
    } finally {
      setBusyId('')
    }
  }

  return (
    <div className="space-y-5">
      {campaigns && <SignupOffer key={campaigns.find((c) => c.is_signup_offer && c.is_active)?.id ?? 'none'} campaigns={campaigns} days={signupDays} reload={reload} />}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-bold">Campaigns</h2>
        <button type="button" className={primaryButton} onClick={() => setEditing('new')} disabled={!campaigns}><Plus className="h-4 w-4" aria-hidden="true" />New campaign</button>
      </div>

      {error && <Alert>{error} <button type="button" className="ml-1 min-h-6 font-semibold underline" onClick={() => void reload()}>Try again</button></Alert>}
      {!campaigns ? !error && <Skeleton /> : campaigns.length === 0 ? (
        <Empty>No campaigns yet. A campaign is the offer behind a voucher, such as £5 off orders over £20.</Empty>
      ) : (
        <ul className="grid gap-3 xl:grid-cols-2" aria-label="Campaigns">
          {campaigns.map((c) => (
            <li key={c.id} className="flex flex-col rounded-xl border border-white/8 bg-[#171515] p-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h3 className="break-words font-bold">{c.name}</h3>
                  <p className="mt-0.5 break-words text-sm text-zinc-300">{offerText(c, catalogue)}</p>
                </div>
                <Switch checked={c.is_active} onChange={() => void toggle(c)} disabled={busyId === c.id} label={`${c.name} active`} />
              </div>
              <p className="mt-2 text-xs tabular-nums text-zinc-400">{ruleSummary(c)}</p>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <StatusBadge tone={c.is_active ? 'good' : 'neutral'}>{c.is_active ? 'Active' : 'Off'}</StatusBadge>
                {c.is_active && c.is_signup_offer && <StatusBadge tone="warn">Welcome offer</StatusBadge>}
                <span className="text-xs tabular-nums text-zinc-400">{OFFER_TYPES.find((t) => t.id === c.offer_type)?.label} · {plural(c.issued, 'code')} issued</span>
              </div>
              <div className="mt-auto flex flex-wrap gap-2 pt-4">
                <button type="button" className={quietButton} onClick={() => onIssue(c.id)} disabled={!c.is_active} aria-label={`Issue codes for ${c.name}`}><Send className="h-4 w-4" aria-hidden="true" />Issue codes</button>
                <button type="button" className={quietButton} onClick={() => setEditing(c)} aria-label={`Edit ${c.name}`}><Pencil className="h-4 w-4" aria-hidden="true" />Edit</button>
                {canDelete && <DeleteButton name={c.name} onClick={() => setDeleting({ kind: 'campaign', ref: c.id, name: c.name })} />}
              </div>
            </li>
          ))}
        </ul>
      )}

      {deleting && <DeleteDialog target={deleting} onDeleted={onDeleted} onClose={() => setDeleting(null)} />}
    </div>
  )
}

/** The one offer every new account receives. */
function SignupOffer({ campaigns, days, reload }: { campaigns: Campaign[]; days: number; reload: () => Promise<void> }) {
  const live = campaigns.find((c) => c.is_signup_offer && c.is_active)
  const [chosen, setChosen] = useState(live?.id ?? '')
  const [saving, setSaving] = useState(false)

  async function save() {
    setSaving(true)
    try {
      await api('campaigns/signup', 'PUT', { campaign_id: chosen || null })
      toast.success(chosen ? 'Welcome offer updated' : 'Welcome offer removed')
      await reload()
    } catch (err) {
      toast.error(messageOf(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <section aria-labelledby="signup-title" className={`rounded-2xl border p-4 sm:p-5 ${live ? 'border-emerald-500/30 bg-emerald-500/[0.06]' : 'border-white/10 bg-zinc-900'}`}>
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div className="flex min-w-0 items-start gap-3">
          <Gift className={`mt-0.5 h-5 w-5 shrink-0 ${live ? 'text-emerald-300' : 'text-zinc-400'}`} aria-hidden="true" />
          <div className="min-w-0">
            <h2 id="signup-title" className="font-bold">Signup welcome offer</h2>
            <p className="mt-0.5 text-sm text-zinc-300">
              {live
                ? <>New customers get <strong className="break-words">{live.customer_title}</strong> when they create an account, valid for {days} days.</>
                : 'New customers do not get a voucher at the moment.'}
            </p>
          </div>
        </div>
        <div className="flex flex-col gap-2 sm:flex-row lg:w-[26rem] lg:shrink-0">
          <select aria-label="Signup welcome offer" value={chosen} onChange={(e) => setChosen(e.target.value)} className={`${inputClass} min-w-0`}>
            <option value="">No welcome offer</option>
            {campaigns.filter((c) => c.is_active).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <button type="button" className={`${primaryButton} shrink-0`} onClick={save} disabled={saving || chosen === (live?.id ?? '')}>
            {saving && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}Save offer
          </button>
        </div>
      </div>
    </section>
  )
}
