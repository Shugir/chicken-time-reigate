'use client'

import { useEffect, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { AlertTriangle, ArrowRight, CalendarDays, Layers, Loader2, Package, Search, TrendingUp, X } from 'lucide-react'
import toast from 'react-hot-toast'
import { Field, inputClass, StatusBadge, Switch } from '@/components/admin/settings/settings-ui'
import { PRICED_CATEGORIES } from '@/lib/order-modifiers'
import {
  BOOSTER_MODES, DAY_LABELS, MAX_FIXED, MAX_PERCENT, MODE_LABELS,
  adjustmentForItem, affectedItems, applyAdjustment, dayList, formatAdjustment, isBoostActiveNow, ukWeekday, validateBoosterInput,
  type AdjustmentType, type BoosterMode, type PriceBooster, type ProductBoost,
} from '@/lib/pricing/price-booster'

type Option = { name: string; price: number }
type Item = { id: string; name: string; category: string | null; price: number | string; is_available: boolean } & Record<string, unknown>

const TAB_ICONS = { all: TrendingUp, days: CalendarDays, category: Layers, products: Package } as const
const SHORT_LABELS: Record<BoosterMode, string> = { all: 'All Products', days: 'By Days', category: 'By Category', products: 'By Products' }
const OPTION_KEYS = [...PRICED_CATEGORIES.map((c) => c.key), 'extras', 'spicy_levels']

const money = (n: number) => `£${n.toFixed(2)}`
const empty = (mode: BoosterMode): PriceBooster => ({
  mode, enabled: false, adjustment_type: 'percent', amount: 0, include_options: false, include_deals: false,
  days: [], categories: [], products: [], per_product: false,
})

/** First priced option on an item, to show how options move too. */
function sampleOption(item: Item): Option | null {
  for (const key of OPTION_KEYS) {
    const list = item[key]
    if (Array.isArray(list)) {
      const hit = (list as Option[]).find((o) => Number(o.price) > 0)
      if (hit) return { name: hit.name, price: Number(hit.price) }
    }
  }
  return null
}

/** "All Products +10% across 64 items" — what the confirmation dialog states. */
function impactSummary(b: PriceBooster, items: Item[]): string {
  const n = affectedItems(b, items).length
  const adj = b.mode === 'products' && b.per_product ? 'custom boosts' : formatAdjustment(b.adjustment_type, b.amount)
  const when = b.mode === 'days' ? ` on ${dayList(b.days)}` : ''
  const extras = [b.include_options && 'options included', b.include_deals && 'deals included'].filter(Boolean).join(', ')
  return `${MODE_LABELS[b.mode]} ${adj}${when} across ${n} item${n === 1 ? '' : 's'}${extras ? ` (${extras})` : ''}`
}

export function PriceBoosterClient() {
  const router = useRouter()
  const [saved, setSaved] = useState<Record<BoosterMode, PriceBooster> | null>(null)
  const [drafts, setDrafts] = useState<Record<BoosterMode, PriceBooster> | null>(null)
  const [items, setItems] = useState<Item[]>([])
  const [loadError, setLoadError] = useState<string | null>(null)
  const [tab, setTab] = useState<BoosterMode>('all')
  const [saving, setSaving] = useState(false)
  const [confirm, setConfirm] = useState<{ mode: BoosterMode; enabled: boolean; summary: string } | null>(null)

  function load() {
    fetch('/api/admin/price-booster', { cache: 'no-store' })
      .then(async (res) => {
        const body = await res.json()
        if (!res.ok) throw new Error(body.error ?? `HTTP ${res.status}`)
        return body as { boosters: PriceBooster[]; items: Item[] }
      })
      .then((body) => {
        const byMode = Object.fromEntries(BOOSTER_MODES.map((m) => [m, body.boosters.find((b) => b.mode === m) ?? empty(m)])) as Record<BoosterMode, PriceBooster>
        setSaved(byMode)
        setDrafts(byMode)
        setItems(body.items)
        const on = BOOSTER_MODES.find((m) => byMode[m].enabled)
        if (on) setTab(on)
      })
      .catch((err) => setLoadError(err instanceof Error ? err.message : 'Could not load Price Booster'))
  }
  useEffect(load, [])

  const active = saved ? BOOSTER_MODES.find((m) => saved[m].enabled) : undefined

  async function save(mode: BoosterMode, enabled: boolean) {
    if (!drafts) return
    setSaving(true)
    try {
      const res = await fetch('/api/admin/price-booster', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...drafts[mode], mode, enabled }),
      })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) {
        toast.error(body.error ?? 'Could not save the Price Booster')
        if (res.status === 409) load()
        return
      }
      const next = body.booster as PriceBooster
      setSaved((s) => s && { ...s, [mode]: next })
      setDrafts((d) => d && { ...d, [mode]: next })
      toast.success(enabled ? `${MODE_LABELS[mode]} Price Booster is ON` : saved?.[mode].enabled ? `${MODE_LABELS[mode]} Price Booster turned off` : 'Settings saved')
      router.refresh() // the admin header alert lives in the server layout
    } finally {
      setSaving(false)
      setConfirm(null)
    }
  }

  /** Turning on, or editing a live booster, changes menu prices: confirm with the impact first. */
  function request(mode: BoosterMode, enabled: boolean) {
    if (!drafts) return
    if (!enabled) return save(mode, false)
    const check = validateBoosterInput(mode, { ...drafts[mode], enabled: true })
    if (!check.ok) return toast.error(check.error)
    setConfirm({ mode, enabled: true, summary: impactSummary({ ...drafts[mode], ...check.value, mode }, items) })
  }

  if (loadError) {
    return (
      <div className="p-6 lg:p-8">
        <div role="alert" className="max-w-xl rounded-2xl border border-red-800/60 bg-red-950/30 p-5 text-sm text-red-200">
          <p className="font-bold">Price Booster could not load.</p>
          <p className="mt-1 text-red-300/80">{loadError}</p>
          <button onClick={() => { setLoadError(null); load() }} className="mt-4 min-h-11 rounded-lg bg-zinc-800 px-4 font-semibold text-white hover:bg-zinc-700">Try again</button>
        </div>
      </div>
    )
  }
  if (!saved || !drafts) {
    return <div className="flex items-center gap-2 p-8 text-sm text-zinc-400"><Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Loading Price Booster…</div>
  }

  const draft = drafts[tab]
  const update = (patch: Partial<PriceBooster>) => setDrafts((d) => d && { ...d, [tab]: { ...d[tab], ...patch } })
  const locked = active !== undefined && active !== tab
  const dirty = JSON.stringify(draft) !== JSON.stringify(saved[tab])

  return (
    <div className="mx-auto max-w-5xl px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
      <header className="mb-6">
        <h1 className="font-heading text-2xl font-bold text-white sm:text-3xl">Price Booster</h1>
        <p className="mt-1 text-sm text-zinc-400">Raise menu prices temporarily without touching the base prices. Only one booster can be on at a time; turning it off restores normal prices instantly.</p>
      </header>

      <div role="tablist" aria-label="Price Booster modes" className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {BOOSTER_MODES.map((m) => {
          const Icon = TAB_ICONS[m]
          const selected = tab === m
          return (
            <button key={m} role="tab" id={`pb-tab-${m}`} aria-selected={selected} aria-controls={`pb-panel-${m}`}
              onClick={() => setTab(m)}
              className={`flex min-h-11 items-center justify-center gap-2 rounded-xl border px-3 py-2 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-red ${
                selected ? 'border-brand-red bg-brand-red/10 text-white' : 'border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-white'
              }`}>
              <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="truncate">{SHORT_LABELS[m]}</span>
              {saved[m].enabled && <span className="h-2 w-2 shrink-0 rounded-full bg-emerald-400" aria-label="(on)" />}
            </button>
          )
        })}
      </div>

      <section role="tabpanel" id={`pb-panel-${tab}`} aria-labelledby={`pb-tab-${tab}`} className="mt-5 space-y-5">
        {locked && active && (
          <div role="alert" className="flex flex-col gap-3 rounded-2xl border border-amber-700/60 bg-amber-950/30 p-4 sm:flex-row sm:items-center sm:justify-between">
            <p className="flex items-start gap-2 text-sm font-semibold text-amber-200">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              Turn off &lsquo;{MODE_LABELS[active]}&rsquo; Price Booster first to use this mode.
            </p>
            <div className="flex shrink-0 gap-2">
              <button onClick={() => setTab(active)} className="min-h-11 rounded-lg bg-zinc-800 px-4 text-sm font-semibold text-white hover:bg-zinc-700">Go to {SHORT_LABELS[active]}</button>
              <button onClick={() => save(active, false)} disabled={saving} className="min-h-11 rounded-lg bg-amber-500 px-4 text-sm font-bold text-zinc-950 hover:bg-amber-400 disabled:opacity-50">Turn it off</button>
            </div>
          </div>
        )}

        <StatusCard mode={tab} booster={saved[tab]} locked={locked} saving={saving} onToggle={(on) => request(tab, on)} />

        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
          <div className="space-y-5 rounded-2xl border border-zinc-800 bg-zinc-900 p-4 sm:p-6">
            <AdjustmentFields type={draft.adjustment_type} amount={draft.amount} idPrefix={`pb-${tab}`}
              onChange={(adjustment_type, amount) => update({ adjustment_type, amount })} />

            {tab === 'days' && <DayPicker days={draft.days} onChange={(days) => update({ days })} />}
            {tab === 'category' && <CategoryPicker items={items} selected={draft.categories} onChange={(categories) => update({ categories })} />}
            {tab === 'products' && <ProductPicker items={items} draft={draft} onChange={update} />}

            <ToggleRow id={`pb-${tab}-options`} title="Include product options/variants/extras"
              description="Raise add-ons, drinks, sides, dips and spice levels too. Free options stay free."
              checked={draft.include_options} onChange={() => update({ include_options: !draft.include_options })} />
            {(tab === 'all' || tab === 'days') && (
              <ToggleRow id={`pb-${tab}-deals`} title="Boost Deals too"
                description="Off: deals keep their normal price. On: fixed-price deals rise by the same amount."
                checked={draft.include_deals} onChange={() => update({ include_deals: !draft.include_deals })} />
            )}

            <div className="flex flex-col-reverse gap-2 border-t border-zinc-800 pt-4 sm:flex-row sm:justify-end">
              <button onClick={() => setDrafts((d) => d && { ...d, [tab]: saved[tab] })} disabled={!dirty || saving}
                className="min-h-11 rounded-lg px-4 text-sm font-semibold text-zinc-300 hover:bg-zinc-800 disabled:opacity-40">Discard changes</button>
              <button onClick={() => (saved[tab].enabled ? request(tab, true) : save(tab, false))} disabled={!dirty || saving}
                className="min-h-11 rounded-lg bg-brand-red px-5 text-sm font-bold text-white hover:bg-red-700 disabled:opacity-40">
                {saved[tab].enabled ? 'Save & apply now' : 'Save settings'}
              </button>
            </div>
          </div>

          <Preview booster={draft} items={items} />
        </div>
      </section>

      {confirm && (
        <ConfirmDialog summary={confirm.summary} live={saved[confirm.mode].enabled} saving={saving}
          onCancel={() => setConfirm(null)} onConfirm={() => save(confirm.mode, true)} />
      )}
    </div>
  )
}

function StatusCard({ mode, booster, locked, saving, onToggle }: {
  mode: BoosterMode; booster: PriceBooster; locked: boolean; saving: boolean; onToggle: (on: boolean) => void
}) {
  const today = DAY_LABELS[ukWeekday(new Date()) - 1]
  const runsToday = isBoostActiveNow(booster, new Date())
  return (
    <div className={`flex items-start justify-between gap-3 rounded-2xl border p-4 sm:p-5 ${booster.enabled ? 'border-emerald-700/60 bg-emerald-950/20' : 'border-zinc-800 bg-zinc-900'}`}>
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <p id={`pb-${mode}-status`} className="text-base font-bold text-white">{MODE_LABELS[mode]} Price Booster</p>
          <StatusBadge tone={booster.enabled ? 'good' : 'neutral'}>{booster.enabled ? 'On' : 'Off'}</StatusBadge>
          {mode === 'days' && booster.enabled && (
            <StatusBadge tone={runsToday ? 'warn' : 'neutral'}>{runsToday ? `Active today (${today})` : `Inactive today (${today})`}</StatusBadge>
          )}
        </div>
        <p className="mt-1.5 text-sm text-zinc-400">
          {booster.enabled
            ? 'Customers are paying boosted prices. Turn off to go back to normal prices.'
            : locked ? 'Locked while another booster is on.' : 'Off: customers pay normal menu prices.'}
        </p>
      </div>
      <Switch checked={booster.enabled} onChange={() => onToggle(!booster.enabled)} disabled={saving || (locked && !booster.enabled)}
        labelledBy={`pb-${mode}-status`} />
    </div>
  )
}

function AdjustmentFields({ type, amount, idPrefix, onChange }: {
  type: AdjustmentType; amount: number; idPrefix: string; onChange: (type: AdjustmentType, amount: number) => void
}) {
  const cap = type === 'percent' ? `Up to ${MAX_PERCENT}%` : `Up to £${MAX_FIXED.toFixed(2)}`
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <fieldset>
        <legend className="mb-1.5 text-sm font-semibold text-zinc-200">Adjustment type</legend>
        <div className="grid grid-cols-2 gap-1 rounded-lg bg-zinc-800 p-1">
          {(['percent', 'fixed'] as const).map((t) => (
            <button key={t} type="button" role="radio" aria-checked={type === t} onClick={() => onChange(t, amount)}
              className={`min-h-10 rounded-md text-sm font-semibold transition-colors ${type === t ? 'bg-zinc-950 text-white shadow' : 'text-zinc-400 hover:text-white'}`}>
              {t === 'percent' ? 'Percentage (%)' : 'Fixed (£)'}
            </button>
          ))}
        </div>
      </fieldset>
      <Field id={`${idPrefix}-amount`} label={type === 'percent' ? 'Increase by (%)' : 'Increase by (£)'} hint={`${cap} per item.`}>
        <input id={`${idPrefix}-amount`} type="number" inputMode="decimal" min={0} step={type === 'percent' ? 0.5 : 0.05}
          max={type === 'percent' ? MAX_PERCENT : MAX_FIXED}
          value={amount || ''} placeholder={type === 'percent' ? 'e.g. 10' : 'e.g. 0.50'}
          onChange={(e) => onChange(type, Number(e.target.value) || 0)}
          aria-invalid={amount > (type === 'percent' ? MAX_PERCENT : MAX_FIXED)}
          className={`${inputClass} tabular-nums`} />
      </Field>
    </div>
  )
}

function ToggleRow({ id, title, description, checked, onChange }: { id: string; title: string; description: string; checked: boolean; onChange: () => void }) {
  return (
    <div className="flex items-start justify-between gap-3 rounded-xl border border-zinc-800 bg-zinc-950/40 p-3.5">
      <div className="min-w-0">
        <p id={id} className="text-sm font-semibold text-white">{title}</p>
        <p className="mt-0.5 text-xs text-zinc-400">{description}</p>
      </div>
      <Switch checked={checked} onChange={onChange} labelledBy={id} onTone="bg-brand-red" />
    </div>
  )
}

function DayPicker({ days, onChange }: { days: number[]; onChange: (days: number[]) => void }) {
  const today = ukWeekday(new Date())
  return (
    <fieldset>
      <legend className="mb-1.5 text-sm font-semibold text-zinc-200">Boost on these days <span className="font-normal text-zinc-500">(UK time)</span></legend>
      <div className="grid grid-cols-4 gap-2 sm:grid-cols-7">
        {DAY_LABELS.map((label, i) => {
          const d = i + 1
          const on = days.includes(d)
          return (
            <button key={label} type="button" aria-pressed={on}
              onClick={() => onChange(on ? days.filter((x) => x !== d) : [...days, d].sort((a, b) => a - b))}
              className={`relative min-h-11 rounded-full border text-sm font-bold transition-colors ${on ? 'border-brand-red bg-brand-red text-white' : 'border-zinc-700 bg-zinc-800 text-zinc-300 hover:text-white'}`}>
              {label}
              {d === today && <span className="absolute -top-1.5 left-1/2 -translate-x-1/2 rounded bg-zinc-100 px-1 text-[9px] font-bold uppercase leading-tight text-zinc-900">Today</span>}
            </button>
          )
        })}
      </div>
      <p className="mt-2 text-xs text-zinc-400" aria-live="polite">
        Today is {DAY_LABELS[today - 1]}: {days.includes(today) ? <span className="font-semibold text-amber-300">a boost day</span> : 'not a boost day'}.
      </p>
    </fieldset>
  )
}

function CategoryPicker({ items, selected, onChange }: { items: Item[]; selected: string[]; onChange: (c: string[]) => void }) {
  const categories = useMemo(() => [...new Set(items.map((i) => (i.category ?? '').trim()).filter(Boolean))].sort(), [items])
  const has = (c: string) => selected.some((s) => s.toLowerCase() === c.toLowerCase())
  return (
    <fieldset>
      <legend className="mb-1.5 text-sm font-semibold text-zinc-200">Categories to boost</legend>
      {categories.length === 0 ? <p className="text-sm text-zinc-500">No menu categories yet.</p> : (
        <div className="flex flex-wrap gap-2">
          {categories.map((c) => (
            <button key={c} type="button" aria-pressed={has(c)}
              onClick={() => onChange(has(c) ? selected.filter((s) => s.toLowerCase() !== c.toLowerCase()) : [...selected, c])}
              className={`min-h-11 rounded-full border px-4 text-sm font-semibold capitalize transition-colors ${has(c) ? 'border-brand-red bg-brand-red/15 text-white' : 'border-zinc-700 bg-zinc-800 text-zinc-300 hover:text-white'}`}>
              {c} <span className="tabular-nums text-zinc-500">({items.filter((i) => (i.category ?? '').trim() === c).length})</span>
            </button>
          ))}
        </div>
      )}
    </fieldset>
  )
}

function ProductPicker({ items, draft, onChange }: { items: Item[]; draft: PriceBooster; onChange: (p: Partial<PriceBooster>) => void }) {
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('')
  const categories = useMemo(() => [...new Set(items.map((i) => (i.category ?? '').trim()).filter(Boolean))].sort(), [items])
  const q = query.trim().toLowerCase()
  const shown = items.filter((i) => (!category || (i.category ?? '').trim() === category) && (!q || i.name.toLowerCase().includes(q)))
  const picked = new Map(draft.products.map((p) => [p.id, p]))
  const toggle = (id: string) => onChange({
    products: picked.has(id)
      ? draft.products.filter((p) => p.id !== id)
      : [...draft.products, { id, adjustment_type: draft.adjustment_type, amount: draft.amount }],
  })
  const setOne = (id: string, patch: Partial<ProductBoost>) =>
    onChange({ products: draft.products.map((p) => (p.id === id ? { ...p, ...patch } : p)) })

  return (
    <div className="space-y-3">
      <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_12rem]">
        <label className="relative block">
          <span className="sr-only">Search products</span>
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" aria-hidden="true" />
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search products" className={`${inputClass} pl-9`} />
        </label>
        <label>
          <span className="sr-only">Filter by category</span>
          <select value={category} onChange={(e) => setCategory(e.target.value)} className={`${inputClass} capitalize`}>
            <option value="">All categories</option>
            {categories.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </label>
      </div>

      <p className="text-xs text-zinc-400" aria-live="polite">{draft.products.length} selected</p>
      <ul className="max-h-80 divide-y divide-zinc-800 overflow-y-auto rounded-xl border border-zinc-800" aria-label="Products">
        {shown.length === 0 && <li className="p-4 text-sm text-zinc-500">No products match.</li>}
        {shown.map((i) => (
          <li key={i.id}>
            <label className="flex min-h-11 cursor-pointer items-center gap-3 px-3 py-2 hover:bg-zinc-800/50">
              <input type="checkbox" checked={picked.has(i.id)} onChange={() => toggle(i.id)} className="h-5 w-5 shrink-0 accent-brand-red" />
              <span className="min-w-0 flex-1 truncate text-sm text-white">{i.name}</span>
              <span className="shrink-0 text-xs capitalize text-zinc-500">{i.category}</span>
              <span className="w-16 shrink-0 text-right text-sm tabular-nums text-zinc-300">{money(Number(i.price))}</span>
            </label>
          </li>
        ))}
      </ul>

      <ToggleRow id="pb-products-custom" title="Customise boost per product"
        description="Off: every selected product gets the boost above. On: set % or £ for each one."
        checked={draft.per_product}
        onChange={() => onChange({
          per_product: !draft.per_product,
          // Start each product from the shared boost so nothing is left blank
          products: draft.products.map((p) => ({ id: p.id, adjustment_type: p.adjustment_type ?? draft.adjustment_type, amount: p.amount ?? draft.amount })),
        })} />

      {draft.per_product && draft.products.length > 0 && (
        <ul className="space-y-2" aria-label="Per-product boosts">
          {draft.products.map((p) => {
            const item = items.find((i) => i.id === p.id)
            const type = p.adjustment_type ?? draft.adjustment_type
            return (
              <li key={p.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 rounded-xl border border-zinc-800 bg-zinc-950/40 p-2.5 sm:grid-cols-[minmax(0,1fr)_7rem_7rem_auto]">
                <span className="col-span-2 truncate text-sm font-semibold text-white sm:col-span-1">{item?.name ?? 'Removed item'}</span>
                <select aria-label={`Boost type for ${item?.name ?? 'item'}`} value={type}
                  onChange={(e) => setOne(p.id, { adjustment_type: e.target.value as AdjustmentType })} className={inputClass}>
                  <option value="percent">%</option>
                  <option value="fixed">£</option>
                </select>
                <input aria-label={`Boost amount for ${item?.name ?? 'item'}`} type="number" inputMode="decimal" min={0}
                  step={type === 'percent' ? 0.5 : 0.05} value={p.amount || ''}
                  onChange={(e) => setOne(p.id, { amount: Number(e.target.value) || 0 })} className={`${inputClass} tabular-nums`} />
                <button type="button" onClick={() => toggle(p.id)} aria-label={`Remove ${item?.name ?? 'item'}`}
                  className="col-span-2 inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg text-zinc-400 hover:bg-zinc-800 hover:text-white sm:col-span-1">
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}

function Preview({ booster, items }: { booster: PriceBooster; items: Item[] }) {
  const pool = booster.mode === 'all' || booster.mode === 'days' ? items.filter((i) => i.is_available) : affectedItems(booster, items)
  const sample = pool.slice(0, 4)
  return (
    <aside aria-label="Price preview" className="h-fit rounded-2xl border border-zinc-800 bg-zinc-900 p-4 sm:p-5 lg:sticky lg:top-6">
      <h2 className="text-sm font-bold text-white">Before → After preview</h2>
      <p className="mt-0.5 text-xs text-zinc-500">Live as you edit. Nothing changes for customers until saved and switched on.</p>
      {sample.length === 0 ? (
        <p className="mt-4 text-sm text-zinc-400">{booster.mode === 'category' ? 'Pick a category to preview.' : 'Pick products to preview.'}</p>
      ) : (
        <ul className="mt-4 space-y-3">
          {sample.map((item) => {
            const adj = adjustmentForItem(booster, item)
            const before = Number(item.price)
            const after = adj && adj.amount > 0 ? applyAdjustment(before, adj) : before
            const option = booster.include_options ? sampleOption(item) : null
            return (
              <li key={item.id} className="rounded-xl bg-zinc-950/50 p-3">
                <p className="truncate text-sm font-semibold text-white">{item.name}</p>
                <p className="mt-1 flex items-center gap-2 text-sm tabular-nums">
                  <span className="text-zinc-400">{money(before)}</span>
                  <ArrowRight className="h-3.5 w-3.5 text-zinc-600" aria-label="becomes" />
                  <span className={after > before ? 'font-bold text-amber-300' : 'text-zinc-300'}>{money(after)}</span>
                </p>
                {option && adj && (
                  <p className="mt-1 truncate text-xs tabular-nums text-zinc-500">
                    {option.name}: {money(option.price)} → {money(adj.amount > 0 ? applyAdjustment(option.price, adj) : option.price)}
                  </p>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </aside>
  )
}

function ConfirmDialog({ summary, live, saving, onCancel, onConfirm }: {
  summary: string; live: boolean; saving: boolean; onCancel: () => void; onConfirm: () => void
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !saving) onCancel() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onCancel, saving])
  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-black/70 p-4 sm:items-center">
      <div role="alertdialog" aria-modal="true" aria-labelledby="pb-confirm-title" aria-describedby="pb-confirm-desc"
        className="w-full max-w-md rounded-2xl border border-zinc-800 bg-zinc-900 p-5 shadow-2xl">
        <h2 id="pb-confirm-title" className="text-lg font-bold text-white">{live ? 'Apply new boosted prices?' : 'Turn on Price Booster?'}</h2>
        <p id="pb-confirm-desc" className="mt-2 text-sm text-zinc-300">
          <span className="font-semibold text-amber-300">{summary}</span>. Customers will pay these prices straight away.
        </p>
        <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button autoFocus onClick={onCancel} disabled={saving} className="min-h-11 rounded-lg px-4 text-sm font-semibold text-zinc-300 hover:bg-zinc-800">Cancel</button>
          <button onClick={onConfirm} disabled={saving}
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-brand-red px-5 text-sm font-bold text-white hover:bg-red-700 disabled:opacity-60">
            {saving && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
            {live ? 'Apply now' : 'Turn on'}
          </button>
        </div>
      </div>
    </div>
  )
}
