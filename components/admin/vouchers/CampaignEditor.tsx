'use client'

import { useState, type FormEvent, type ReactNode } from 'react'
import toast from 'react-hot-toast'
import { ArrowLeft, Loader2 } from 'lucide-react'
import { Field, inputClass } from '@/components/admin/settings/settings-ui'
import { VoucherTicket } from '@/components/vouchers/VoucherTicket'
import { freeItemIds } from '@/lib/vouchers/evaluate'
import { CAMPAIGN_DAYS, checkCampaign, offerUses, OFFER_TYPES, previewTicket, ruleSummary, type Campaign, type CampaignField, type CampaignInput } from '@/lib/vouchers/campaign'
import { MAX_VOUCHERS_PER_ORDER } from '@/lib/vouchers/session'
import type { Catalogue } from './CampaignsTab'
import { Alert, api, ApiError, Choice, messageOf, Notice, plural, primaryButton, quietButton } from './shared'
import { TargetPicker } from './TargetPicker'

const toPounds = (pence: number | null) => (pence ? (pence / 100).toFixed(2) : '')
/** Pence from what was typed. NaN when it is not an amount of money, which the check refuses. */
const toPence = (typed: string) => (/^\d+(\.\d{1,2})?$/.test(typed.trim()) ? Math.round(Number(typed) * 100) : NaN)
const price = (value: number | string) => `£${Number(value).toFixed(2)}`

const BLANK: CampaignInput = {
  name: '', customer_title: '', customer_subtitle: null, offer_type: 'fixed_cart', discount_pence: null, discount_percent: null,
  max_discount_pence: null, min_order_pence: 0, applicable_deal_ids: [], applicable_item_ids: [], free_item_id: null, order_channel: 'all',
  valid_days_of_week: [0, 1, 2, 3, 4, 5, 6], valid_time_start: null, valid_time_end: null, first_order_only: false, stackable: true,
  combines_with_codes: false, default_max_uses: 1,
}

/** What is on the menu now. Anything deleted since is dropped, so it cannot be kept by accident. */
const stillThere = (ids: string[], options: { id: string }[]) => ids.filter((id) => options.some((o) => o.id === id))

export function CampaignEditor({ campaign, catalogue, onClose, onSaved }: {
  campaign: Campaign | null
  catalogue: Catalogue
  onClose: () => void
  onSaved: () => Promise<void>
}) {
  const start: CampaignInput = campaign ? {
    ...campaign,
    applicable_deal_ids: stillThere(campaign.applicable_deal_ids, catalogue.deals),
    applicable_item_ids: stillThere(campaign.offer_type === 'free_item' ? freeItemIds(campaign) : campaign.applicable_item_ids, catalogue.items),
  } : BLANK
  // Amounts are kept as typed, and turned into pence for the preview and the save.
  const [form, setForm] = useState<CampaignInput>(start)
  const [typed, setTyped] = useState({
    amount: toPounds(start.discount_pence), percent: start.discount_percent ? String(Number(start.discount_percent)) : '',
    cap: toPounds(start.max_discount_pence), minimum: toPounds(start.min_order_pence), uses: String(start.default_max_uses),
  })
  const [problem, setProblem] = useState<{ field?: string; message: string } | null>(null)
  const [saving, setSaving] = useState(false)
  // Judged on what was saved, so an offer whose deals have all gone does not turn into one for everything.
  const [targeted, setTargeted] = useState(campaign ? campaign.applicable_deal_ids.length + campaign.applicable_item_ids.length > 0 : false)
  const [previewExpiry] = useState(() => Date.now() + 30 * 86_400_000)

  const set = (patch: Partial<CampaignInput>) => { setForm((f) => ({ ...f, ...patch })); setProblem(null) }
  const type = (patch: Partial<typeof typed>) => { setTyped((t) => ({ ...t, ...patch })); setProblem(null) }
  const uses = offerUses(form.offer_type)
  /** The offer can be for the whole order, so choosing deals and items is a choice of its own. */
  const canBeWhole = !uses.one && !uses.item
  const whole = canBeWhole && !targeted
  const chosenCount = form.applicable_deal_ids.length + form.applicable_item_ids.length
  const draft: CampaignInput = {
    ...form,
    ...(whole ? { applicable_deal_ids: [], applicable_item_ids: [] } : {}),
    discount_pence: uses.pounds ? toPence(typed.amount) : null,
    discount_percent: uses.percent ? Number(typed.percent) : null,
    max_discount_pence: uses.cap && typed.cap.trim() ? toPence(typed.cap) : null,
    min_order_pence: typed.minimum.trim() ? toPence(typed.minimum) : 0,
    default_max_uses: Number(typed.uses),
  }

  function fail(message: string, field?: string) {
    setProblem({ message, field })
    const target = field && document.getElementById(`campaign-${field}`)
    if (target) (target.matches('input, select') ? target : target.querySelector<HTMLElement>('input, select'))?.focus()
  }

  async function save(e: FormEvent) {
    e.preventDefault()
    if (canBeWhole && targeted && chosenCount === 0) return fail('Choose at least one deal or item, or choose “Everything”.', 'applicable_deal_ids')
    const checked = checkCampaign({ ...draft })
    if (!checked.ok) return fail(checked.error, checked.field)
    setSaving(true)
    try {
      await api(campaign ? `campaigns/${campaign.id}` : 'campaigns', campaign ? 'PATCH' : 'POST', checked.value)
      toast.success(campaign ? 'Campaign saved' : 'Campaign created')
      await onSaved()
    } catch (err) {
      fail(messageOf(err), err instanceof ApiError ? err.field : undefined)
      setSaving(false)
    }
  }

  const errorFor = (field: CampaignField) => (problem?.field === field ? problem.message : undefined)
  const input = (field: CampaignField) => ({
    id: `campaign-${field}`, className: inputClass, 'aria-invalid': !!errorFor(field),
    'aria-describedby': errorFor(field) ? `campaign-${field}-error` : undefined,
  })
  const field = (name: CampaignField, label: string, children: ReactNode, hint?: string) => (
    <Field id={`campaign-${name}`} label={label} hint={hint} error={errorFor(name)}>{children}</Field>
  )
  /** A set of choices, named and described like a single field. */
  const group = (name: CampaignField, label: string, children: ReactNode, hint?: string) => (
    <fieldset id={`campaign-${name}`} className="min-w-0">
      <legend className="mb-1.5 text-sm font-semibold text-zinc-200">{label}</legend>
      {children}
      {errorFor(name) ? <p role="alert" className="mt-1.5 text-xs font-medium text-red-400">{errorFor(name)}</p> : hint && <p className="mt-1.5 text-xs text-zinc-500">{hint}</p>}
    </fieldset>
  )

  const dealOptions = catalogue.deals.map((d) => ({ id: d.id, name: d.name, hint: price(d.price), available: d.is_active }))
  const itemOptions = catalogue.items.map((i) => ({ id: i.id, name: i.name, hint: price(i.price), available: i.is_available, category: i.category ?? 'Other' }))
  const dealPicker = <TargetPicker noun="deal" options={dealOptions} chosen={form.applicable_deal_ids} onChange={(applicable_deal_ids) => set({ applicable_deal_ids })} />
  const itemPicker = <TargetPicker noun="item" options={itemOptions} chosen={form.applicable_item_ids} onChange={(applicable_item_ids) => set({ applicable_item_ids })} />
  const toggleIn = <T,>(list: T[], value: T) => (list.includes(value) ? list.filter((v) => v !== value) : [...list, value])
  const box = 'space-y-4 rounded-2xl border border-white/8 bg-[#171515] p-4 sm:p-5'

  return (
    <form onSubmit={save} noValidate aria-label={campaign ? 'Edit campaign' : 'New campaign'} className="space-y-4">
      <button type="button" className={quietButton} onClick={onClose}><ArrowLeft className="h-4 w-4" aria-hidden="true" />All campaigns</button>
      <h2 className="break-words text-lg font-bold">{campaign ? `Edit ${campaign.name}` : 'New campaign'}</h2>
      {campaign && campaign.issued > 0 && (
        <Notice>{plural(campaign.issued, 'code has', 'codes have')} already been issued. Changes to the offer apply to those codes too. For a different offer, create a new campaign.</Notice>
      )}

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(18rem,22rem)]">
        <div className="min-w-0 space-y-4">
          <section aria-label="Names" className={box}>
            {field('name', 'Campaign name', <input {...input('name')} value={form.name} maxLength={80} onChange={(e) => set({ name: e.target.value })} />, 'Only staff see this.')}
            <div className="grid gap-4 sm:grid-cols-2">
              {field('customer_title', 'Ticket title', <input {...input('customer_title')} value={form.customer_title} maxLength={60} placeholder="£5 OFF" onChange={(e) => set({ customer_title: e.target.value })} />)}
              {field('customer_subtitle', 'Ticket subtitle (optional)', <input {...input('customer_subtitle')} value={form.customer_subtitle ?? ''} maxLength={120} placeholder="Thanks for being a regular" onChange={(e) => set({ customer_subtitle: e.target.value })} />)}
            </div>
          </section>

          <section aria-label="Offer" className={box}>
            {group('offer_type', 'What does it give?', (
              <div className="grid gap-2 sm:grid-cols-2 2xl:grid-cols-3">
                {OFFER_TYPES.map((t) => <Choice key={t.id} type="radio" name="offer_type" title={t.label} checked={form.offer_type === t.id} onChange={() => set({
                  offer_type: t.id,
                  // The free items and the items an offer is for are different lists.
                  ...((t.id === 'free_item') !== uses.item ? { applicable_item_ids: [] } : {}),
                })} />)}
              </div>
            ))}
            <div className="grid gap-4 sm:grid-cols-2">
              {uses.pounds && field('discount_pence', 'Amount off (£)', <input {...input('discount_pence')} inputMode="decimal" placeholder="5.00" value={typed.amount} onChange={(e) => type({ amount: e.target.value })} />)}
              {uses.percent && field('discount_percent', 'Percentage off (%)', <input {...input('discount_percent')} inputMode="decimal" placeholder="20" value={typed.percent} onChange={(e) => type({ percent: e.target.value })} />)}
              {uses.cap && field('max_discount_pence', 'Most it can take off (£, optional)', <input {...input('max_discount_pence')} inputMode="decimal" placeholder="No cap" value={typed.cap} onChange={(e) => type({ cap: e.target.value })} />)}
              {field('min_order_pence', 'Minimum spend (£)', <input {...input('min_order_pence')} inputMode="decimal" placeholder="No minimum" value={typed.minimum} onChange={(e) => type({ minimum: e.target.value })} />)}
            </div>
            {canBeWhole && (
              <fieldset className="min-w-0">
                <legend className="mb-1.5 text-sm font-semibold text-zinc-200">What is it for?</legend>
                <div className="grid gap-2 sm:grid-cols-2">
                  <Choice type="radio" name="targeted" title="Everything" hint={form.offer_type === 'free_delivery' ? 'Any delivery order.' : 'The whole order.'} checked={!targeted} onChange={() => { setTargeted(false); setProblem(null) }} />
                  <Choice type="radio" name="targeted" title="Selected deals and items" hint={form.offer_type === 'free_delivery' ? 'The order must have at least one of them.' : 'Only their price is discounted.'} checked={targeted} onChange={() => { setTargeted(true); setProblem(null) }} />
                </div>
              </fieldset>
            )}
            {uses.item && group('free_item_id', 'Which items can be free?', itemPicker, 'The customer adds one to their basket and the voucher takes its price off. If they have several, the cheapest is free.')}
            {!whole && group('applicable_deal_ids', uses.item ? 'Only when they buy one of these deals (optional)' : 'Which deals?', dealPicker,
              uses.item ? 'Leave empty to give the item with any order.' : uses.one ? 'One box or item per voucher is discounted, the dearest one chosen here.' : undefined)}
            {!whole && !uses.item && group('applicable_item_ids', 'Which menu items?', itemPicker, 'Items bought on their own, not the contents of a deal.')}
          </section>

          <section aria-label="When and how it can be used" className={box}>
            {field('order_channel', 'Works on', (
              <select {...input('order_channel')} value={form.order_channel} onChange={(e) => set({ order_channel: e.target.value as CampaignInput['order_channel'] })}>
                <option value="all">Delivery and Collection</option>
                <option value="delivery">Delivery only</option>
                <option value="pickup" disabled={form.offer_type === 'free_delivery'}>Collection only</option>
              </select>
            ))}
            {group('valid_days_of_week', 'Days', (
              <div className="grid grid-cols-4 gap-2 sm:grid-cols-7">
                {CAMPAIGN_DAYS.map((d) => {
                  const on = form.valid_days_of_week.includes(d.id)
                  return (
                    <label key={d.id} className={`flex min-h-11 cursor-pointer items-center justify-center rounded-lg border text-sm font-semibold has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-brand-red ${on ? 'border-brand-red bg-brand-red/10 text-white' : 'border-white/10 text-zinc-400 hover:bg-white/5'}`}>
                      <input type="checkbox" className="sr-only" checked={on} onChange={() => set({ valid_days_of_week: toggleIn(form.valid_days_of_week, d.id) })} />{d.label}
                    </label>
                  )
                })}
              </div>
            ))}
            {group('valid_time_start', 'Hours, UK time (optional)', (
              <div className="grid grid-cols-2 gap-3">
                <input type="time" aria-label="From" className={inputClass} value={form.valid_time_start?.slice(0, 5) ?? ''} onChange={(e) => set({ valid_time_start: e.target.value || null })} />
                <input type="time" aria-label="Until" className={inputClass} value={form.valid_time_end?.slice(0, 5) ?? ''} onChange={(e) => set({ valid_time_end: e.target.value || null })} />
              </div>
            ), 'Leave both empty for all day. An end before the start runs past midnight.')}
            {field('default_max_uses', 'Uses per code', <input {...input('default_max_uses')} inputMode="numeric" value={typed.uses} onChange={(e) => type({ uses: e.target.value })} />, 'Print batches can set their own.')}
            <Choice type="checkbox" name="first_order_only" title="First order only" hint="Refused for anyone who has ordered before." checked={form.first_order_only} onChange={() => set({ first_order_only: !form.first_order_only })} />
            <Choice type="checkbox" name="stackable" title="Combines with other vouchers" hint={`Up to ${MAX_VOUCHERS_PER_ORDER} on one order. Otherwise it has to be the only voucher.`} checked={form.stackable} onChange={() => set({ stackable: !form.stackable })} />
            <Choice type="checkbox" name="combines_with_codes" title="Combines with promo codes and rewards" hint="Otherwise the customer picks one or the other." checked={form.combines_with_codes} onChange={() => set({ combines_with_codes: !form.combines_with_codes })} />
          </section>
        </div>

        <aside aria-label="Live preview" className="min-w-0 space-y-3 lg:sticky lg:top-6">
          <h3 className="text-sm font-semibold text-zinc-200">What the customer sees</h3>
          <ul inert className="dark"><VoucherTicket voucher={previewTicket(draft, new Date(previewExpiry).toISOString())} state="available" now={previewExpiry - 30 * 86_400_000} onApply={() => {}} /></ul>
          <p className="text-xs tabular-nums text-zinc-400">{ruleSummary(draft)}</p>
          {problem && !problem.field && <Alert>{problem.message}</Alert>}
          <button type="submit" className={`${primaryButton} w-full`} disabled={saving}>
            {saving && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}{campaign ? 'Save changes' : 'Create campaign'}
          </button>
        </aside>
      </div>
    </form>
  )
}
