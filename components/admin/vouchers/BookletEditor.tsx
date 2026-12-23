'use client'

import { useState, type FormEvent, type ReactNode } from 'react'
import toast from 'react-hot-toast'
import { ArrowDown, ArrowLeft, ArrowUp, Loader2, Plus, Trash2 } from 'lucide-react'
import { Field, inputClass } from '@/components/admin/settings/settings-ui'
import { brandLogo, DEFAULT_EMAIL_LOGO } from '@/lib/brand-logo'
import { londonToday, ukDate } from '@/lib/reports/periods'
import { BOOKLET_THEMES, checkBooklet, MAX_SLOTS, MIN_SLOTS, previewStrips, slotDays, STANDARD_TERMS, type Booklet, type BookletSlot } from '@/lib/vouchers/booklet'
import { buildBookletHtml } from '@/lib/vouchers/booklet-email'
import { ruleSummary, type Campaign } from '@/lib/vouchers/campaign'
import type { Sheet, ShopDetails } from '@/lib/vouchers/print'
import { Alert, api, ApiError, Choice, messageOf, Notice, plural, primaryButton, quietButton, TabList } from './shared'
import { VoucherPages } from './VoucherSheet'

const PREVIEWS = [
  { id: 'a5', label: 'A5 Single Print' },
  { id: 'a4', label: 'A4 2-Up Print' },
  { id: 'email', label: 'Customer Email' },
] as const

/** A slot as typed: numbers stay text until they are checked. */
interface SlotForm { key: number; campaign_id: string; label: string; start: string; duration: string }
const whole = (typed: string) => (/^\d+$/.test(typed.trim()) ? Number(typed) : NaN)
const toSlot = (s: SlotForm): BookletSlot => ({ campaign_id: s.campaign_id, label: s.label, start_offset_days: whole(s.start), duration_days: whole(s.duration) })

const NEW_SLOTS: SlotForm[] = [
  { key: 0, campaign_id: '', label: 'THIS WEEK', start: '0', duration: '7' },
  { key: 1, campaign_id: '', label: 'NEXT WEEK', start: '7', duration: '7' },
]

export function BookletEditor({ booklet, campaigns, shop, onClose, onSaved }: {
  booklet: Booklet | null
  campaigns: Campaign[]
  shop: ShopDetails
  onClose: () => void
  onSaved: () => Promise<void>
}) {
  const [form, setForm] = useState({
    title: booklet?.title ?? '', subtitle: booklet?.subtitle ?? '', headline_savings_text: booklet?.headline_savings_text ?? '',
    theme_key: booklet?.theme_key ?? 'brand_red', footer_terms: booklet?.footer_terms ?? '', is_active: booklet?.is_active ?? true,
  })
  // Never fewer than two: deleting a campaign can leave a booklet with one voucher, or none.
  const [slots, setSlots] = useState<SlotForm[]>(() => {
    const saved = (booklet?.slots ?? []).map((s, key) => ({ key, campaign_id: s.campaign_id, label: s.label ?? '', start: String(s.start_offset_days), duration: String(s.duration_days) }))
    return [...saved, ...NEW_SLOTS.slice(saved.length)]
  })
  const [preview, setPreview] = useState<(typeof PREVIEWS)[number]['id']>('a5')
  const [problem, setProblem] = useState<{ field?: string; message: string } | null>(null)
  const [saving, setSaving] = useState(false)
  const [today] = useState(() => londonToday(new Date()))

  const set = (patch: Partial<typeof form>) => { setForm((f) => ({ ...f, ...patch })); setProblem(null) }
  const setSlot = (i: number, patch: Partial<SlotForm>) => { setSlots((all) => all.map((s, n) => (n === i ? { ...s, ...patch } : s))); setProblem(null) }
  const move = (i: number, by: number) => {
    setSlots((all) => { const next = [...all]; [next[i], next[i + by]] = [next[i + by], next[i]]; return next })
    setProblem(null)
  }
  const add = () => setSlots((all) => {
    const last = all[all.length - 1]
    return [...all, { key: Math.max(...all.map((s) => s.key)) + 1, campaign_id: '', label: '', start: String((whole(last.start) || 0) + (whole(last.duration) || 7)), duration: '7' }]
  })

  function fail(message: string, field?: string) {
    setProblem({ message, field })
    if (field) document.getElementById(`booklet-${field}`)?.focus()
  }

  async function save(e: FormEvent) {
    e.preventDefault()
    const checked = checkBooklet({ ...form, slots: slots.map(toSlot) })
    if (!checked.ok) return fail(checked.error, checked.field)
    setSaving(true)
    try {
      await api(booklet ? `booklets/${booklet.id}` : 'booklets', booklet ? 'PATCH' : 'POST', checked.value)
      toast.success(booklet ? 'Booklet saved' : 'Booklet created')
      await onSaved()
    } catch (err) {
      fail(messageOf(err), err instanceof ApiError ? err.field : undefined)
      setSaving(false)
    }
  }

  const errorFor = (field: string) => (problem?.field === field ? problem.message : undefined)
  const input = (field: string) => ({
    id: `booklet-${field}`, className: inputClass, 'aria-invalid': !!errorFor(field), 'aria-describedby': errorFor(field) ? `booklet-${field}-error` : undefined,
  })
  const field = (name: string, label: string, children: ReactNode, hint?: string) => (
    <Field id={`booklet-${name}`} label={label} hint={hint} error={errorFor(name)}>{children}</Field>
  )
  const box = 'space-y-4 rounded-2xl border border-white/8 bg-[#171515] p-4 sm:p-5'
  const iconButton = `${quietButton} min-w-11 px-0`

  const cover = {
    title: form.title.trim() || 'Booklet title', subtitle: form.subtitle.trim() || null, headline_savings_text: form.headline_savings_text.trim() || null,
    theme_key: form.theme_key, footer_terms: form.footer_terms.trim() || STANDARD_TERMS,
  }
  const strips = previewStrips(slots.map(toSlot), campaigns, today)
  const sheet: Sheet = { cover, firstName: null, strips, perSheet: slots.length }

  return (
    <form onSubmit={save} noValidate aria-label={booklet ? 'Edit booklet' : 'New booklet'} className="space-y-4">
      <button type="button" className={quietButton} onClick={onClose}><ArrowLeft className="h-4 w-4" aria-hidden="true" />All booklets</button>
      <h2 className="break-words text-lg font-bold">{booklet ? `Edit ${booklet.title}` : 'New booklet'}</h2>
      {!!booklet?.batches && <Notice>This booklet has been issued {plural(booklet.batches, 'time')}. Codes already issued keep their offers, labels and dates. A new title, colour or terms will show if those batches are printed or emailed again.</Notice>}

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(20rem,28rem)]">
        <div className="min-w-0 space-y-4">
          <section aria-label="Cover" className={box}>
            {field('title', 'Title', <input {...input('title')} value={form.title} maxLength={60} placeholder="Your winter treats" onChange={(e) => set({ title: e.target.value })} />)}
            <div className="grid gap-4 sm:grid-cols-2">
              {field('subtitle', 'Subtitle (optional)', <input {...input('subtitle')} value={form.subtitle} maxLength={100} placeholder="A little thank you" onChange={(e) => set({ subtitle: e.target.value })} />)}
              {field('headline_savings_text', 'Savings headline (optional)', <input {...input('headline_savings_text')} value={form.headline_savings_text} maxLength={24} placeholder="WORTH £18" onChange={(e) => set({ headline_savings_text: e.target.value })} />)}
            </div>
            {field('theme_key', 'Colour', (
              <select {...input('theme_key')} value={form.theme_key} onChange={(e) => set({ theme_key: e.target.value })}>
                {BOOKLET_THEMES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
              </select>
            ))}
            {field('footer_terms', 'Terms at the foot (optional)', <textarea {...input('footer_terms')} rows={3} value={form.footer_terms} maxLength={300} placeholder={STANDARD_TERMS} onChange={(e) => set({ footer_terms: e.target.value })} />, 'The dates and rules of each voucher are added for you.')}
            <Choice type="checkbox" name="is_active" title="Active" hint="Only active booklets can be issued." checked={form.is_active} onChange={() => set({ is_active: !form.is_active })} />
          </section>

          <section aria-labelledby="slots-title" className="space-y-3">
            <h3 id="slots-title" className="font-bold">Vouchers</h3>
            <ol className="space-y-3">
              {slots.map((s, i) => {
                const slot = toSlot(s)
                const chosen = campaigns.find((c) => c.id === s.campaign_id)
                const dated = slot.start_offset_days >= 0 && slot.start_offset_days <= 365 && slot.duration_days >= 1 && slot.duration_days <= 365
                const days = dated ? slotDays(slot, today) : null
                return (
                  <li key={s.key}>
                    <fieldset className={box}>
                      <legend className="sr-only">Voucher {i + 1}</legend>
                      <div className="flex items-center justify-between gap-3">
                        <p aria-hidden="true" className="font-semibold">Voucher {i + 1}</p>
                        <div className="flex gap-2">
                          <button type="button" className={iconButton} disabled={i === 0} onClick={() => move(i, -1)} aria-label={`Move voucher ${i + 1} up`}><ArrowUp className="h-4 w-4" aria-hidden="true" /></button>
                          <button type="button" className={iconButton} disabled={i === slots.length - 1} onClick={() => move(i, 1)} aria-label={`Move voucher ${i + 1} down`}><ArrowDown className="h-4 w-4" aria-hidden="true" /></button>
                          <button type="button" className={iconButton} disabled={slots.length <= MIN_SLOTS} onClick={() => { setSlots((all) => all.filter((_, n) => n !== i)); setProblem(null) }} aria-label={`Remove voucher ${i + 1}`}><Trash2 className="h-4 w-4" aria-hidden="true" /></button>
                        </div>
                      </div>
                      {field(`slot-${i}-campaign`, 'Campaign', (
                        <select {...input(`slot-${i}-campaign`)} value={s.campaign_id} onChange={(e) => setSlot(i, { campaign_id: e.target.value })}>
                          <option value="">Choose a campaign</option>
                          {campaigns.filter((c) => c.is_active || c.id === s.campaign_id).map((c) => <option key={c.id} value={c.id}>{c.name} – {c.customer_title}{c.is_active ? '' : ' (switched off)'}</option>)}
                        </select>
                      ), chosen ? ruleSummary(chosen) : 'Only active campaigns are listed.')}
                      <div className="grid gap-4 sm:grid-cols-3">
                        {field(`slot-${i}-label`, 'Label (optional)', <input {...input(`slot-${i}-label`)} value={s.label} maxLength={20} placeholder={`WEEK ${i + 1}`} onChange={(e) => setSlot(i, { label: e.target.value })} />)}
                        {field(`slot-${i}-start`, 'Starts after (days)', <input {...input(`slot-${i}-start`)} inputMode="numeric" value={s.start} onChange={(e) => setSlot(i, { start: e.target.value })} />)}
                        {field(`slot-${i}-duration`, 'Lasts (days)', <input {...input(`slot-${i}-duration`)} inputMode="numeric" value={s.duration} onChange={(e) => setSlot(i, { duration: e.target.value })} />)}
                      </div>
                      {days && <p className="text-xs tabular-nums text-zinc-400">If issued today: {ukDate(days.from)} to {ukDate(days.until)}</p>}
                    </fieldset>
                  </li>
                )
              })}
            </ol>
            {slots.length < MAX_SLOTS && <button type="button" className={quietButton} onClick={add}><Plus className="h-4 w-4" aria-hidden="true" />Add voucher</button>}
          </section>
        </div>

        <aside aria-label="Live preview" className="min-w-0 space-y-3 lg:sticky lg:top-6">
          <TabList label="Preview" prefix="preview" tabs={PREVIEWS} value={preview} onChange={setPreview} />
          <div role="tabpanel" id={`preview-panel-${preview}`} aria-labelledby={`preview-tab-${preview}`} tabIndex={0} className="overflow-hidden rounded-xl bg-zinc-800 p-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-red">
            {preview === 'email'
              // The real email, in a frame of its own: no scripts, and links go nowhere.
              ? <iframe title="Customer email preview" sandbox="" className="h-[36rem] w-full rounded bg-white" srcDoc={buildBookletHtml({ name: 'Jane', cover, strips }, brandLogo(shop.logoUrl, DEFAULT_EMAIL_LOGO), '#')} />
              : <VoucherPages sheets={preview === 'a4' ? [sheet, sheet] : [sheet]} layout={preview} shop={shop} />}
          </div>
          <p className="text-xs text-zinc-400">{strips.length < slots.length ? 'Choose a campaign for every voucher to see them all. ' : ''}Sample code and today’s dates.</p>
          {problem && (!problem.field || problem.field === 'slots') && <Alert>{problem.message}</Alert>}
          <button type="submit" className={`${primaryButton} w-full`} disabled={saving}>
            {saving && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}{booklet ? 'Save changes' : 'Create booklet'}
          </button>
        </aside>
      </div>
    </form>
  )
}
