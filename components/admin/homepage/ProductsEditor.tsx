'use client'

import { useState } from 'react'
import { ArrowDown, ArrowUp, Loader2, Search, ShoppingBag, X } from 'lucide-react'
import toast from 'react-hot-toast'
import { inputClass, ModePicker, Section } from '@/components/admin/settings/settings-ui'
import {
  BADGES, hiddenReason, MAX_CARDS, pickHomeProducts, validateProductChoice,
  type Badge, type ChosenProduct, type HomeCategory, type HomeItem, type ProductChoice, type ProductMode,
} from '@/lib/homepage/products'
import type { HomepageSettings } from '@/lib/homepage/server'
import { publish } from './HomepageClient'

const MODES: readonly { value: ProductMode; label: string; description: string }[] = [
  { value: 'products', label: 'Products I choose', description: 'Pick the products and their order.' },
  { value: 'categories', label: 'Whole categories', description: 'Shows products from the categories you tick, taking turns.' },
  { value: 'auto', label: 'Automatic', description: 'Shows a mix from the whole menu, products with a photo first.' },
]

const iconButton = 'inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-zinc-400 hover:bg-zinc-800 hover:text-white disabled:opacity-30'

/** Only the choice: the settings also carry the hero picture. */
const choiceOf = ({ products_mode, products, category_ids }: ProductChoice): ProductChoice => ({ products_mode, products, category_ids })

export function ProductsEditor({ settings, items, categories, onSaved }: {
  settings: HomepageSettings; items: HomeItem[]; categories: HomeCategory[]; onSaved: (s: HomepageSettings) => void
}) {
  const [draft, setDraft] = useState<ProductChoice>(() => choiceOf(settings))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const saved = choiceOf(settings)
  const dirty = JSON.stringify(draft) !== JSON.stringify(saved)
  const mode = draft.products_mode
  const cards = pickHomeProducts(draft, items, categories)
  const chosenShowing = draft.products.some((p) => !hiddenReason(items.find((i) => i.id === p.id), categories))
  const categoryShowing = items.some((i) => !hiddenReason(i, categories.filter((c) => draft.category_ids.includes(c.id))))
  const fellBack = mode === 'products' ? !chosenShowing : mode === 'categories' && !categoryShowing

  const update = (patch: Partial<ProductChoice>) => { setError(null); setDraft((d) => ({ ...d, ...patch })) }

  async function save() {
    const check = validateProductChoice({ ...draft })
    if (!check.ok) return setError(check.error)
    setSaving(true)
    setError(null)
    try {
      const next = await publish(check.value)
      onSaved(next)
      setDraft(choiceOf(next))
      toast.success('The homepage products are live')
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Section id="products" icon={ShoppingBag} title="Products row" description="The row of products under “What Reigate can't stop ordering”. Names, photos and prices come from the menu.">
      <div>
        <p id="products-mode" className="text-sm font-semibold text-zinc-200">What to show</p>
        <ModePicker name="products_mode" labelledBy="products-mode" options={MODES} value={mode} disabled={saving} onChange={(products_mode) => update({ products_mode })} />
      </div>

      {mode === 'products' && <Products chosen={draft.products} items={items} categories={categories} onChange={(products) => update({ products })} />}
      {mode === 'categories' && <Categories chosen={draft.category_ids} items={items} categories={categories} onChange={(category_ids) => update({ category_ids })} />}

      <div className="rounded-xl border border-zinc-800 bg-zinc-950/40 p-4 text-sm" aria-live="polite">
        <p className="font-semibold text-white">Customers will see {cards.length} {cards.length === 1 ? 'product' : 'products'}</p>
        {fellBack && cards.length > 0 && <p className="mt-1 text-amber-300">Nothing you chose can be ordered now, so the homepage uses the automatic mix until something can.</p>}
        <p className="mt-1 text-zinc-400">{cards.length ? cards.map((c) => c.name).join(' · ') : 'Nothing on the menu can be ordered, so this section is hidden.'}</p>
        <p className="mt-2 text-xs text-zinc-500">Up to {MAX_CARDS} are shown. Sold-out and hidden products are left out and return on their own.</p>
      </div>

      {error && <p role="alert" className="rounded-xl border border-red-800/60 bg-red-950/30 p-4 text-sm font-semibold text-red-200">{error}</p>}

      <div className="flex flex-col-reverse gap-2 border-t border-zinc-800 pt-4 sm:flex-row sm:justify-end">
        <button type="button" onClick={() => { setError(null); setDraft(saved) }} disabled={!dirty || saving}
          className="min-h-11 rounded-lg px-4 text-sm font-semibold text-zinc-300 hover:bg-zinc-800 disabled:opacity-40">Discard changes</button>
        <button type="button" onClick={save} disabled={!dirty || saving}
          className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-brand-red px-5 text-sm font-bold text-white hover:bg-red-700 disabled:opacity-40">
          {saving && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />} Publish products
        </button>
      </div>
    </Section>
  )
}

function Products({ chosen, items, categories, onChange }: {
  chosen: ChosenProduct[]; items: HomeItem[]; categories: HomeCategory[]; onChange: (p: ChosenProduct[]) => void
}) {
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('')
  const q = query.trim().toLowerCase()
  const shown = items.filter((i) => i.name.toLowerCase().includes(q) && (!category || (i.category ?? '').toLowerCase() === category))
  const full = chosen.length >= MAX_CARDS
  const isChosen = (id: string) => chosen.some((p) => p.id === id)
  const toggle = (id: string) => onChange(isChosen(id) ? chosen.filter((p) => p.id !== id) : [...chosen, { id, badge: null }])
  const move = (from: number, to: number) => {
    const next = [...chosen]
    next.splice(to, 0, ...next.splice(from, 1))
    onChange(next)
  }

  return (
    <div className="space-y-4">
      {chosen.length > 0 && (
        <ol className="space-y-2" aria-label="Chosen products, in order">
          {chosen.map((p, index) => {
            const item = items.find((i) => i.id === p.id)
            const name = item?.name ?? 'Deleted product'
            const problem = hiddenReason(item, categories)
            return (
              <li key={p.id} className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-xl border border-zinc-800 bg-zinc-950/40 p-2 pl-3">
                <span className="w-5 shrink-0 text-sm tabular-nums text-zinc-500">{index + 1}</span>
                <span className="min-w-0 flex-1 basis-40">
                  <span className="block truncate text-sm font-semibold text-white">{name}</span>
                  {problem ? <span className="block text-xs text-amber-300">{problem}: customers do not see it here</span>
                    : !item?.image_url && <span className="block text-xs text-amber-300">No photo: shows the shop logo</span>}
                </span>
                <span className="ml-auto flex items-center">
                  <select aria-label={`Badge for ${name}`} value={p.badge ?? ''} className={`${inputClass} mr-1 w-32`}
                    onChange={(e) => onChange(chosen.map((x) => x.id === p.id ? { ...x, badge: (e.target.value || null) as Badge | null } : x))}>
                    <option value="">No badge</option>
                    {BADGES.map((b) => <option key={b} value={b}>{b}</option>)}
                  </select>
                  <button type="button" aria-label={`Move ${name} up`} disabled={index === 0} onClick={() => move(index, index - 1)} className={iconButton}><ArrowUp className="h-4 w-4" aria-hidden="true" /></button>
                  <button type="button" aria-label={`Move ${name} down`} disabled={index === chosen.length - 1} onClick={() => move(index, index + 1)} className={iconButton}><ArrowDown className="h-4 w-4" aria-hidden="true" /></button>
                  <button type="button" aria-label={`Remove ${name}`} onClick={() => toggle(p.id)} className={iconButton}><X className="h-4 w-4" aria-hidden="true" /></button>
                </span>
              </li>
            )
          })}
        </ol>
      )}

      <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_12rem]">
        <label className="relative block">
          <span className="sr-only">Search products</span>
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" aria-hidden="true" />
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search products" className={`${inputClass} pl-9`} />
        </label>
        <select aria-label="Filter by category" value={category} onChange={(e) => setCategory(e.target.value)} className={inputClass}>
          <option value="">All categories</option>
          {categories.map((c) => <option key={c.id} value={c.slug}>{c.name}</option>)}
        </select>
      </div>
      <p className="text-xs text-zinc-400" aria-live="polite">{chosen.length} of {MAX_CARDS} chosen</p>
      <ul className="max-h-80 divide-y divide-zinc-800 overflow-y-auto rounded-xl border border-zinc-800" aria-label="Menu products">
        {shown.length === 0 && <li className="p-4 text-sm text-zinc-500">No products match.</li>}
        {shown.map((i) => {
          const problem = hiddenReason(i, categories)
          return (
            <li key={i.id}>
              <label className="flex min-h-11 cursor-pointer items-center gap-3 px-3 py-2 hover:bg-zinc-800/50 has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-40">
                <input type="checkbox" checked={isChosen(i.id)} disabled={full && !isChosen(i.id)} onChange={() => toggle(i.id)} className="h-5 w-5 shrink-0 accent-brand-red" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm text-white">{i.name}</span>
                  {problem && <span className="block text-xs text-amber-300">{problem}</span>}
                </span>
                <span className="w-16 shrink-0 text-right text-sm tabular-nums text-zinc-300">£{Number(i.price).toFixed(2)}</span>
              </label>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

function Categories({ chosen, items, categories, onChange }: {
  chosen: string[]; items: HomeItem[]; categories: HomeCategory[]; onChange: (ids: string[]) => void
}) {
  return (
    <fieldset>
      <legend className="mb-2 text-sm font-semibold text-zinc-200">Categories to show</legend>
      <div className="flex flex-wrap gap-2">
        {categories.map((c) => {
          const on = chosen.includes(c.id)
          const count = items.filter((i) => !hiddenReason(i, [c])).length
          return (
            <button key={c.id} type="button" aria-pressed={on} onClick={() => onChange(on ? chosen.filter((x) => x !== c.id) : [...chosen, c.id])}
              className={`min-h-11 rounded-lg border px-4 text-sm font-semibold transition-colors ${on ? 'border-brand-red bg-brand-red/15 text-white' : 'border-zinc-700 bg-zinc-800 text-zinc-300 hover:text-white'}`}>
              {c.name} <span className="tabular-nums text-zinc-400">({c.is_active ? count : 'hidden'})</span>
            </button>
          )
        })}
      </div>
    </fieldset>
  )
}
