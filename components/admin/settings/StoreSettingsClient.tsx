'use client'

import { VAT_NUMBER_MAX } from '@/lib/vat'
import { useEffect, useMemo, useState } from 'react'
import Image from 'next/image'
import toast from 'react-hot-toast'
import {
  AlertTriangle, Calendar, Clock, Copy, ExternalLink, Loader2, Plus,
  Power, Receipt, Store, Trash2, UploadCloud,
} from 'lucide-react'
import { supabase } from '@/lib/supabase-browser'
import { DAYS, isOvernight, type DayKey, type DayHours, type Holiday } from '@/lib/store-status'
import { MAINTENANCE_ETA_MAX, MAINTENANCE_MESSAGE_MAX } from '@/lib/maintenance/settings'
import {
  buildPatch, copyDayToAll, draftFromSettings, validateDraft,
  type DraftErrors, type SettingsDraft, type StoreSettingsRow,
} from '@/lib/admin/settings-form'
import { effectiveOrderMode, type OrderMode } from '@/lib/order-mode'
import { ControlRow, Field, ModePicker, SaveBar, Section, StatusBadge, Switch, inputClass } from './settings-ui'
import { brandLogo, customBrandLogo } from '@/lib/brand-logo'
import { announceBrandLogoChange } from '@/lib/use-brand-logo'

const DAY_LABELS: Record<DayKey, string> = {
  monday: 'Monday', tuesday: 'Tuesday', wednesday: 'Wednesday',
  thursday: 'Thursday', friday: 'Friday', saturday: 'Saturday', sunday: 'Sunday',
}

const SECTIONS = [
  { id: 'status',  label: 'Store status' },
  { id: 'contact', label: 'Business & contact' },
  { id: 'hours',   label: 'Opening hours' },
  { id: 'orders',  label: 'Orders & receipts' },
] as const

const ORDER_MODE_OPTIONS = [
  { value: 'both', label: 'Delivery & Collection', description: 'Customers choose either.' },
  { value: 'delivery_only', label: 'Delivery Only', description: 'Collection is switched off.' },
  { value: 'collection_only', label: 'Collection Only', description: 'Delivery is switched off.' },
  { value: 'disabled', label: 'Both Disabled', description: 'Online ordering is paused. Checkout is blocked and a banner says so.' },
] as const satisfies readonly { value: OrderMode; label: string; description: string }[]

type Instant = 'orders' | 'open' | 'maintenance' | 'vat' | 'logo' | 'holiday' | null

async function patchSettings(body: Record<string, unknown>): Promise<StoreSettingsRow> {
  const res = await fetch('/api/admin/store-settings', {
    method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  })
  if (!res.ok) {
    const detail = await res.json().catch(() => null) as { error?: string } | null
    throw new Error(detail?.error ?? 'Save failed')
  }
  return res.json() as Promise<StoreSettingsRow>
}

function formatHoliday(date: string) {
  const d = new Date(`${date}T00:00:00`)
  return Number.isNaN(d.getTime())
    ? date
    : d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })
}

/** Loads the settings row, then hands it to the form. */
export function StoreSettingsClient() {
  const [initial, setInitial] = useState<StoreSettingsRow | null>(null)
  const [loadError, setLoadError] = useState(false)

  function load() {
    fetch('/api/admin/store-settings')
      .then((r) => { if (!r.ok) throw new Error(); return r.json() })
      .then((data: StoreSettingsRow) => setInitial(data))
      .catch(() => setLoadError(true))
  }
  useEffect(load, [])

  if (loadError) {
    return (
      <div className="px-4 py-16 flex flex-col items-center gap-4 text-center">
        <AlertTriangle className="w-8 h-8 text-red-400" aria-hidden="true" />
        <p className="text-sm text-zinc-300">Couldn&rsquo;t load store settings.</p>
        <button type="button" onClick={() => { setLoadError(false); load() }} className="min-h-11 px-4 rounded-lg bg-zinc-800 text-sm font-semibold text-white hover:bg-zinc-700">
          Try again
        </button>
      </div>
    )
  }

  if (!initial) {
    return (
      <div className="px-4 py-24 flex justify-center" role="status" aria-label="Loading settings">
        <Loader2 className="w-8 h-8 text-zinc-600 animate-spin" aria-hidden="true" />
      </div>
    )
  }

  return <StoreSettingsForm initial={initial} />
}

export function StoreSettingsForm({ initial }: { initial: StoreSettingsRow }) {
  const [settings, setSettings] = useState<StoreSettingsRow>(initial)
  const [draft, setDraft] = useState<SettingsDraft>(() => draftFromSettings(initial))
  const [errors, setErrors] = useState<DraftErrors>({})
  const [saving, setSaving] = useState(false)
  const [justSaved, setJustSaved] = useState(false)
  const [busy, setBusy] = useState<Instant>(null)
  const [logoError, setLogoError] = useState<string | null>(null)
  const [newDate, setNewDate] = useState('')
  const [newNote, setNewNote] = useState('')

  const patch = useMemo(() => buildPatch(settings, draft), [settings, draft])
  const dirty = Object.keys(patch).length > 0

  // Leaving with unsaved edits loses them, so ask first.
  useEffect(() => {
    if (!dirty) return
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault() }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  function edit<K extends keyof SettingsDraft>(field: K, value: SettingsDraft[K]) {
    setDraft((d) => ({ ...d, [field]: value }))
    setErrors((e) => (e[field] ? { ...e, [field]: undefined } : e))
    setJustSaved(false)
  }

  function editDay(day: DayKey, field: keyof DayHours, value: boolean | string) {
    edit('business_hours', { ...draft.business_hours, [day]: { ...draft.business_hours[day], [field]: value } })
  }

  async function save() {
    if (saving) return
    const found = validateDraft(draft)
    setErrors(found)
    if (Object.keys(found).length > 0) {
      toast.error('Fix the highlighted fields before saving')
      return
    }
    setSaving(true)
    try {
      const updated = await patchSettings(buildPatch(settings, draft))
      setSettings(updated)
      setDraft(draftFromSettings(updated))
      setJustSaved(true)
      setTimeout(() => setJustSaved(false), 2500)
      toast.success('Settings saved')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Save failed')
    } finally {
      setSaving(false)
    }
  }

  function discard() {
    setDraft(draftFromSettings(settings))
    setErrors({})
  }

  /** Switches save the moment they flip, and flip back if the save fails. */
  async function instant(kind: Instant, body: Partial<StoreSettingsRow>, done: string) {
    if (busy) return
    const before = settings
    setSettings({ ...settings, ...body })
    setBusy(kind)
    try {
      setSettings(await patchSettings(body))
      toast.success(done)
    } catch (err) {
      setSettings(before)
      toast.error(err instanceof Error ? err.message : 'Failed to update')
    } finally {
      setBusy(null)
    }
  }

  function changeOrderMode(mode: OrderMode) {
    const open = mode !== 'disabled'
    // Pausing and resuming still move the manual open flag with them, as the old switch did.
    const flips = open !== (effectiveOrderMode(settings) !== 'disabled')
    const label = ORDER_MODE_OPTIONS.find((o) => o.value === mode)!.label
    void instant('orders', { order_mode: mode, is_accepting_orders: open, ...(flips ? { is_open: open } : {}) },
      open ? `Now taking orders: ${label}` : 'Orders paused')
  }

  async function saveHolidays(next: Holiday[], done: string) {
    setBusy('holiday')
    try {
      setSettings(await patchSettings({ holidays: next }))
      toast.success(done)
      return true
    } catch {
      toast.error('Failed to save closure dates')
      return false
    } finally {
      setBusy(null)
    }
  }

  async function addHoliday() {
    if (!newDate) return
    const next = [...(settings.holidays ?? []), { date: newDate, note: newNote.trim() || undefined }]
      .sort((a, b) => a.date.localeCompare(b.date))
    if (await saveHolidays(next, 'Closure added')) { setNewDate(''); setNewNote('') }
  }

  async function handleLogoUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file) return
    setBusy('logo'); setLogoError(null)
    try {
      const { error: uploadError } = await supabase.storage.from('brand').upload('logos/logo', file, { upsert: true, contentType: file.type })
      if (uploadError) throw new Error(uploadError.message)
      const { data: { publicUrl } } = supabase.storage.from('brand').getPublicUrl('logos/logo')
      setSettings(await patchSettings({ logo_url: `${publicUrl}?t=${Date.now()}` }))
      announceBrandLogoChange()
      toast.success('Logo updated')
    } catch (err) {
      setLogoError(err instanceof Error ? err.message : 'Upload failed')
    } finally {
      setBusy(null)
      e.target.value = ''
    }
  }

  const orderMode = effectiveOrderMode(settings)
  const takingOrders = orderMode !== 'disabled'
  const maintenanceOn = settings.maintenance_mode
  const holidays = settings.holidays ?? []
  const showBar = dirty || saving || justSaved

  return (
    <div className="min-w-0">
      {/* Page header with the live state at a glance */}
      <header className="px-4 sm:px-6 lg:px-8 pt-6 pb-4 border-b border-zinc-800 bg-zinc-900/40">
        <div className="mx-auto max-w-5xl">
          <h1 className="text-xl sm:text-2xl font-bold text-white">Store Settings</h1>
          <p className="text-sm text-zinc-400 mt-1">Switches apply instantly. Text, numbers and hours save from the bar at the bottom.</p>
          <div className="mt-4 flex flex-wrap gap-2" aria-label="Current store status">
            {maintenanceOn
              ? <StatusBadge tone="bad">Maintenance</StatusBadge>
              : <StatusBadge tone="good">Site live</StatusBadge>}
            {takingOrders
              ? <StatusBadge tone={orderMode === 'both' ? 'good' : 'warn'}>{orderMode === 'both' ? 'Taking orders' : orderMode === 'delivery_only' ? 'Delivery only' : 'Collection only'}</StatusBadge>
              : <StatusBadge tone="bad">Orders paused</StatusBadge>}
            {settings.is_open
              ? <StatusBadge tone="neutral">Following hours</StatusBadge>
              : <StatusBadge tone="warn">Manually closed</StatusBadge>}
          </div>
        </div>
      </header>

      {/* Jump nav: scrolls inside itself on narrow screens, never the page */}
      <nav aria-label="Settings sections" className="sticky top-14 lg:top-0 z-20 bg-zinc-950/95 backdrop-blur border-b border-zinc-800">
        <div className="mx-auto max-w-5xl px-4 sm:px-6 lg:px-8">
          <ul className="flex gap-1 overflow-x-auto py-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {SECTIONS.map((s) => (
              <li key={s.id} className="shrink-0">
                <a href={`#${s.id}`} className="inline-flex min-h-10 items-center px-3 rounded-lg text-sm font-semibold text-zinc-400 hover:text-white hover:bg-zinc-800 transition-colors whitespace-nowrap">
                  {s.label}
                </a>
              </li>
            ))}
          </ul>
        </div>
      </nav>

      <div className="mx-auto max-w-5xl px-4 sm:px-6 lg:px-8 py-6 pb-36 space-y-6">

        {/* ── Store status ── */}
        <Section id="status" icon={Power} title="Store status" description="High-impact switches. Each one takes effect for customers immediately.">
          <div className={`rounded-xl border p-4 transition-colors ${takingOrders ? 'bg-zinc-950/40 border-zinc-800' : 'bg-red-950/30 border-red-800/60'}`}>
            <div className="flex flex-wrap items-center gap-2">
              <p id="ctl-orders" className="text-sm font-bold text-white">Order types</p>
              {takingOrders ? <StatusBadge tone="good">Taking orders</StatusBadge> : <StatusBadge tone="bad">Paused</StatusBadge>}
            </div>
            <p className="text-sm text-zinc-400 mt-1.5 leading-snug">What customers can order right now. Opening hours still apply.</p>
            <ModePicker
              name="order-mode" labelledBy="ctl-orders" options={ORDER_MODE_OPTIONS}
              value={orderMode} disabled={busy === 'orders'} onChange={changeOrderMode}
            />
          </div>

          <ControlRow
            id="ctl-open"
            title="Manual open override"
            badge={settings.is_open ? <StatusBadge tone="neutral">Open</StatusBadge> : <StatusBadge tone="warn">Closed</StatusBadge>}
            description="Turn off to show the shop as closed even during opening hours. Weekly hours are not changed."
          >
            <Switch
              checked={settings.is_open} labelledBy="ctl-open" disabled={busy === 'open'}
              onChange={() => instant('open', { is_open: !settings.is_open }, settings.is_open ? 'Store manually closed' : 'Store open')}
            />
          </ControlRow>

          <ControlRow
            id="ctl-maintenance"
            title="Maintenance mode"
            badge={maintenanceOn ? <StatusBadge tone="bad">On</StatusBadge> : <StatusBadge tone="good">Live</StatusBadge>}
            description={maintenanceOn
              ? 'Customers see the maintenance page and cannot order. Signed-in staff keep full access.'
              : 'Hide the storefront behind a maintenance page and block ordering until you switch it back.'}
            alert={maintenanceOn}
          >
            <Switch
              checked={maintenanceOn} labelledBy="ctl-maintenance" disabled={busy === 'maintenance'} onTone="bg-red-600"
              onChange={() => instant('maintenance', { maintenance_mode: !maintenanceOn }, maintenanceOn ? 'Store is live again' : 'Maintenance mode on: site hidden from customers')}
            />
          </ControlRow>

          <div className="grid gap-5 md:grid-cols-[2fr_1fr]">
            <Field
              id="maintenance-message" label="Maintenance message" error={errors.maintenance_message}
              hint="Leave blank to use the standard message."
              counter={<span className={`text-xs tabular-nums ${draft.maintenance_message.length > MAINTENANCE_MESSAGE_MAX ? 'text-red-400' : 'text-zinc-500'}`}>{draft.maintenance_message.length}/{MAINTENANCE_MESSAGE_MAX}</span>}
            >
              <textarea
                id="maintenance-message" rows={3} maxLength={MAINTENANCE_MESSAGE_MAX}
                value={draft.maintenance_message} onChange={(e) => edit('maintenance_message', e.target.value)}
                aria-invalid={!!errors.maintenance_message}
                placeholder="We're making a few quick improvements. Please check back shortly."
                className={`${inputClass} resize-y`}
              />
            </Field>
            <Field id="maintenance-eta" label="Estimated return" hint="Optional." error={errors.maintenance_eta}>
              <input
                id="maintenance-eta" type="text" maxLength={MAINTENANCE_ETA_MAX}
                value={draft.maintenance_eta} onChange={(e) => edit('maintenance_eta', e.target.value)}
                aria-invalid={!!errors.maintenance_eta}
                placeholder="e.g. Back at 6:00 PM"
                className={inputClass}
              />
            </Field>
          </div>
          <div className="flex flex-wrap gap-2">
            <a href="/maintenance?preview=1" target="_blank" rel="noopener noreferrer"
              className="inline-flex min-h-11 items-center gap-2 px-3.5 rounded-lg bg-zinc-800 text-zinc-200 hover:bg-zinc-700 text-sm font-semibold transition-colors">
              <ExternalLink className="w-4 h-4" aria-hidden="true" /> Preview maintenance page
            </a>
            <a href="/" target="_blank" rel="noopener noreferrer"
              className="inline-flex min-h-11 items-center gap-2 px-3.5 rounded-lg bg-zinc-800 text-zinc-200 hover:bg-zinc-700 text-sm font-semibold transition-colors">
              <Store className="w-4 h-4" aria-hidden="true" /> View storefront
            </a>
          </div>
        </Section>

        {/* ── Business & contact ── */}
        <Section id="contact" icon={Store} title="Business & contact" description="Shown in the site footer, on receipts and in customer emails.">
          <div className="grid gap-5 md:grid-cols-2">
            <Field id="contact-phone" label="Phone number" hint="Leave blank to hide the phone line.">
              <input id="contact-phone" type="tel" autoComplete="tel" value={draft.contact_phone}
                onChange={(e) => edit('contact_phone', e.target.value)} placeholder="01737 123456" className={inputClass} />
            </Field>
            <Field id="contact-email" label="Contact email">
              <input id="contact-email" type="email" autoComplete="email" value={draft.contact_email}
                onChange={(e) => edit('contact_email', e.target.value)} placeholder="contact@newchickentime.com" className={inputClass} />
            </Field>
          </div>
          <Field id="store-address" label="Store address">
            <textarea id="store-address" rows={2} value={draft.store_address}
              onChange={(e) => edit('store_address', e.target.value)}
              placeholder="12 High Street, Reigate, Surrey RH2 9AZ" className={`${inputClass} resize-none`} />
          </Field>

          <div className="flex flex-col gap-4 sm:flex-row sm:items-center pt-1">
            <div className="w-36 h-16 rounded-lg bg-zinc-800 border border-zinc-700 flex items-center justify-center overflow-hidden shrink-0">
              <Image src={brandLogo(settings.logo_url)} alt="Current brand logo" width={144} height={64}
                className="object-contain w-full h-full p-1" unoptimized={!!customBrandLogo(settings.logo_url)} />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-zinc-200">Brand logo</p>
              <p className="text-xs text-zinc-500 mt-0.5">Header and receipts. PNG, JPG or WebP. Uploads immediately.</p>
              <label className={`mt-2 inline-flex min-h-11 items-center gap-2 px-4 rounded-lg text-sm font-semibold transition-colors focus-within:ring-2 focus-within:ring-brand-red ${busy === 'logo' ? 'bg-zinc-700 text-zinc-400 cursor-wait' : 'bg-zinc-800 hover:bg-zinc-700 text-white cursor-pointer'}`}>
                {busy === 'logo'
                  ? <><Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> Uploading…</>
                  : <><UploadCloud className="w-4 h-4" aria-hidden="true" /> Upload new logo</>}
                <input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" disabled={busy === 'logo'} onChange={handleLogoUpload} />
              </label>
              {logoError && <p role="alert" className="mt-2 text-xs text-red-400">{logoError}</p>}
            </div>
          </div>
        </Section>

        {/* ── Opening hours ── */}
        <Section
          id="hours" icon={Clock} title="Opening hours"
          description="Controls when the shop opens and closes automatically."
          action={
            <button type="button" onClick={() => edit('business_hours', copyDayToAll(draft.business_hours, 'monday'))}
              className="inline-flex min-h-11 items-center gap-2 px-3.5 rounded-lg bg-zinc-800 text-zinc-200 hover:bg-zinc-700 text-sm font-semibold transition-colors">
              <Copy className="w-4 h-4" aria-hidden="true" /> Copy Monday to all days
            </button>
          }
        >
          {errors.business_hours && <p role="alert" className="text-sm font-medium text-red-400">{errors.business_hours}</p>}
          <ul className="divide-y divide-zinc-800 rounded-xl border border-zinc-800 overflow-hidden">
            {DAYS.map((day) => {
              const h = draft.business_hours[day]
              return (
                <li key={day} className={`flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:gap-6 ${h.enabled ? 'bg-zinc-950/40' : 'bg-zinc-950/10'}`}>
                  <div className="flex items-center justify-between gap-3 sm:w-56 sm:shrink-0">
                    <span id={`day-${day}`} className="text-sm font-semibold text-white">{DAY_LABELS[day]}</span>
                    <div className="flex items-center gap-1">
                      <span className={`text-xs font-semibold ${h.enabled ? 'text-emerald-400' : 'text-zinc-500'}`}>{h.enabled ? 'Open' : 'Closed'}</span>
                      <Switch checked={h.enabled} label={`${DAY_LABELS[day]} open`} onChange={() => editDay(day, 'enabled', !h.enabled)} />
                    </div>
                  </div>
                  {h.enabled ? (
                    <div className="grid grid-cols-2 gap-3 sm:flex-1">
                      <label className="min-w-0">
                        <span className="block text-xs text-zinc-500 mb-1">From</span>
                        <input type="time" value={h.open} onChange={(e) => editDay(day, 'open', e.target.value)}
                          aria-label={`${DAY_LABELS[day]} opening time`} className={`${inputClass} tabular-nums`} />
                      </label>
                      <label className="min-w-0">
                        <span className="flex items-center gap-1.5 text-xs text-zinc-500 mb-1">
                          To
                          {h.open && h.close && isOvernight(h) && (
                            <span className="rounded px-1.5 py-px text-[10px] font-semibold uppercase tracking-wide bg-zinc-800 text-amber-300">Next day</span>
                          )}
                        </span>
                        <input type="time" value={h.close} onChange={(e) => editDay(day, 'close', e.target.value)}
                          aria-label={`${DAY_LABELS[day]} closing time`} className={`${inputClass} tabular-nums`} />
                      </label>
                    </div>
                  ) : (
                    <p className="text-sm text-zinc-500 sm:flex-1">Closed all day</p>
                  )}
                </li>
              )
            })}
          </ul>

          <div className="pt-2">
            <div className="flex items-center gap-2">
              <Calendar className="w-4 h-4 text-zinc-400" aria-hidden="true" />
              <h3 className="text-sm font-bold text-white">Holiday closures</h3>
            </div>
            <p className="text-xs text-zinc-500 mt-1">Full-day closures for specific dates. Adding or removing one saves immediately.</p>

            {holidays.length > 0 ? (
              <ul className="mt-3 space-y-2">
                {holidays.map((h) => (
                  <li key={h.date} className="flex items-center justify-between gap-3 bg-zinc-950/40 border border-zinc-800 rounded-xl pl-4 pr-1 py-1">
                    <div className="min-w-0 py-1.5">
                      <p className="text-sm font-semibold text-white tabular-nums">{formatHoliday(h.date)}</p>
                      {h.note && <p className="text-xs text-zinc-400 truncate">{h.note}</p>}
                    </div>
                    <button type="button" aria-label={`Remove closure on ${formatHoliday(h.date)}`} disabled={busy === 'holiday'}
                      onClick={() => saveHolidays(holidays.filter((x) => x.date !== h.date), 'Closure removed')}
                      className="w-11 h-11 shrink-0 flex items-center justify-center rounded-lg text-zinc-500 hover:text-red-400 hover:bg-red-500/10 transition-colors disabled:opacity-50">
                      <Trash2 className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-3 text-sm text-zinc-500">No closures planned.</p>
            )}

            <div className="mt-3 grid gap-3 sm:grid-cols-[minmax(0,11rem)_minmax(0,1fr)_auto] sm:items-end">
              <Field id="holiday-date" label="Date">
                <input id="holiday-date" type="date" value={newDate} onChange={(e) => setNewDate(e.target.value)} className={inputClass} />
              </Field>
              <Field id="holiday-note" label="Note">
                <input id="holiday-note" type="text" value={newNote} onChange={(e) => setNewNote(e.target.value)}
                  placeholder="e.g. Christmas Day" className={inputClass} />
              </Field>
              <button type="button" onClick={addHoliday} disabled={!newDate || busy === 'holiday'}
                className="inline-flex min-h-11 items-center justify-center gap-2 px-4 rounded-lg bg-zinc-100 text-zinc-900 hover:bg-white text-sm font-bold transition-colors disabled:opacity-40">
                {busy === 'holiday' ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <Plus className="w-4 h-4" aria-hidden="true" />}
                Add closure
              </button>
            </div>
          </div>
        </Section>

        {/* ── Orders & receipts ── */}
        <Section id="orders" icon={Receipt} title="Orders & receipts" description="Wait time shown on the storefront and the VAT line on receipts.">
          <div className="grid gap-5 md:grid-cols-2">
            <Field id="prep-time" label="Estimated wait time (minutes)" hint="Shown to customers. 1 to 120." error={errors.prep_time_minutes}>
              <input id="prep-time" type="number" inputMode="numeric" min={1} max={120} step={1}
                value={draft.prep_time_minutes} onChange={(e) => edit('prep_time_minutes', e.target.value)}
                aria-invalid={!!errors.prep_time_minutes} placeholder="25" className={`${inputClass} tabular-nums`} />
            </Field>
            <Field id="vat-rate" label="VAT rate (%)" hint="Used for the VAT line. 0 to 100." error={errors.vat_rate}>
              <input id="vat-rate" type="number" inputMode="decimal" min={0} max={100} step={0.01}
                value={draft.vat_rate} onChange={(e) => edit('vat_rate', e.target.value)}
                aria-invalid={!!errors.vat_rate} placeholder="20" className={`${inputClass} tabular-nums`} />
            </Field>
            <Field id="vat-number" label="VAT registration number" hint="Optional. Printed as “VAT No” when the VAT line is shown." error={errors.vat_number}>
              <input id="vat-number" type="text" autoComplete="off" autoCapitalize="characters" spellCheck={false}
                maxLength={VAT_NUMBER_MAX + 10}
                value={draft.vat_number} onChange={(e) => edit('vat_number', e.target.value)}
                aria-invalid={!!errors.vat_number} placeholder="GB 123 456 789" className={`${inputClass} tabular-nums`} />
            </Field>
          </div>
          <ControlRow
            id="ctl-vat"
            title="Show “VAT included” on receipts"
            badge={settings.show_vat ? <StatusBadge tone="good">Shown</StatusBadge> : <StatusBadge tone="neutral">Hidden</StatusBadge>}
            description="Display only. Turn on if the business is VAT-registered. Prices are already VAT-inclusive."
          >
            <Switch
              checked={settings.show_vat} labelledBy="ctl-vat" disabled={busy === 'vat'}
              onChange={() => instant('vat', { show_vat: !settings.show_vat }, settings.show_vat ? 'VAT line hidden' : 'VAT line shown on receipts')}
            />
          </ControlRow>
        </Section>

      </div>

      {showBar && (
        <SaveBar
          changed={Object.keys(patch).length} saving={saving} justSaved={justSaved}
          onSave={save} onDiscard={discard}
        />
      )}
    </div>
  )
}
