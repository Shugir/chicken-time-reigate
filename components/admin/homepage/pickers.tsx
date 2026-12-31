'use client'

import { useState, type ReactNode } from 'react'
import { ArrowDown, ArrowUp, Loader2, Search, X } from 'lucide-react'
import { inputClass } from '@/components/admin/settings/settings-ui'
import { BADGES, MAX_CARDS, type Badge, type ChosenProduct, type HomeCard } from '@/lib/homepage/products'

/** A product or deal staff can choose. `problem`: why customers do not see it now. */
export interface Option { id: string; name: string; price: string; group: string; problem: string | null; photo: boolean }
export type Noun = 'product' | 'deal'

const iconButton = 'inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-zinc-400 hover:bg-zinc-800 hover:text-white disabled:opacity-30'

/** Products or deals chosen one by one, in order. */
export function ItemPicker({ noun, chosen, options, groups, badges = false, onChange }: {
  noun: Noun; chosen: ChosenProduct[]; options: Option[]; groups: { value: string; label: string }[]
  badges?: boolean; onChange: (chosen: ChosenProduct[]) => void
}) {
  const [query, setQuery] = useState('')
  const [group, setGroup] = useState('')
  const q = query.trim().toLowerCase()
  const shown = options.filter((o) => o.name.toLowerCase().includes(q) && (!group || o.group === group))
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
        <ol className="space-y-2" aria-label={`Chosen ${noun}s, in order`}>
          {chosen.map((p, index) => {
            const option = options.find((o) => o.id === p.id)
            const name = option?.name ?? `Deleted ${noun}`
            const problem = option ? option.problem : 'Deleted'
            return (
              <li key={p.id} className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-xl border border-zinc-800 bg-zinc-950/40 p-2 pl-3">
                <span className="w-5 shrink-0 text-sm tabular-nums text-zinc-500">{index + 1}</span>
                <span className="min-w-0 flex-1 basis-40">
                  <span className="block truncate text-sm font-semibold text-white">{name}</span>
                  {problem ? <span className="block text-xs text-amber-300">{problem}: customers do not see it here</span>
                    : !option?.photo && <span className="block text-xs text-amber-300">No photo: shows the shop logo</span>}
                </span>
                <span className="ml-auto flex items-center">
                  {badges && (
                    <select aria-label={`Badge for ${name}`} value={p.badge ?? ''} className={`${inputClass} mr-1 w-32`}
                      onChange={(e) => onChange(chosen.map((x) => x.id === p.id ? { ...x, badge: (e.target.value || null) as Badge | null } : x))}>
                      <option value="">No badge</option>
                      {BADGES.map((b) => <option key={b} value={b}>{b}</option>)}
                    </select>
                  )}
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
          <span className="sr-only">Search {noun}s</span>
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" aria-hidden="true" />
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={`Search ${noun}s`} className={`${inputClass} pl-9`} />
        </label>
        <select aria-label={`Filter ${noun}s by category`} value={group} onChange={(e) => setGroup(e.target.value)} className={inputClass}>
          <option value="">All categories</option>
          {groups.map((g) => <option key={g.value} value={g.value}>{g.label}</option>)}
        </select>
      </div>
      <p className="text-xs text-zinc-400" aria-live="polite">{chosen.length} of {MAX_CARDS} chosen</p>
      <ul className="max-h-80 divide-y divide-zinc-800 overflow-y-auto rounded-xl border border-zinc-800" aria-label={noun === 'deal' ? 'All deals' : 'Menu products'}>
        {shown.length === 0 && <li className="p-4 text-sm text-zinc-500">No {noun}s match.</li>}
        {shown.map((o) => (
          <li key={o.id}>
            <label className="flex min-h-11 cursor-pointer items-center gap-3 px-3 py-2 hover:bg-zinc-800/50 has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-40">
              <input type="checkbox" checked={isChosen(o.id)} disabled={full && !isChosen(o.id)} onChange={() => toggle(o.id)} className="h-5 w-5 shrink-0 accent-brand-red" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm text-white">{o.name}</span>
                {o.problem && <span className="block text-xs text-amber-300">{o.problem}</span>}
              </span>
              <span className="w-16 shrink-0 text-right text-sm tabular-nums text-zinc-300">{o.price}</span>
            </label>
          </li>
        ))}
      </ul>
    </div>
  )
}

/** Whole categories. `count`: how many in it customers can order now. */
export function CategoryPicker({ legend, chosen, categories, onChange }: {
  legend: string; chosen: string[]; categories: { id: string; name: string; is_active: boolean; count: number }[]; onChange: (ids: string[]) => void
}) {
  return (
    <fieldset>
      <legend className="mb-2 text-sm font-semibold text-zinc-200">{legend}</legend>
      <div className="flex flex-wrap gap-2">
        {categories.map((c) => {
          const on = chosen.includes(c.id)
          return (
            <button key={c.id} type="button" aria-pressed={on} onClick={() => onChange(on ? chosen.filter((x) => x !== c.id) : [...chosen, c.id])}
              className={`min-h-11 rounded-lg border px-4 text-sm font-semibold transition-colors ${on ? 'border-brand-red bg-brand-red/15 text-white' : 'border-zinc-700 bg-zinc-800 text-zinc-300 hover:text-white'}`}>
              {c.name} <span className="tabular-nums text-zinc-400">({c.is_active ? c.count : 'hidden'})</span>
            </button>
          )
        })}
      </div>
    </fieldset>
  )
}

/** What the row will show, and the buttons that publish or drop the change. */
export function RowFooter({ noun, cards, empty, children, error, dirty, saving, onDiscard, onSave }: {
  noun: Noun; cards: HomeCard[]; empty: string; children?: ReactNode
  error: string | null; dirty: boolean; saving: boolean; onDiscard: () => void; onSave: () => void
}) {
  return (
    <>
      <div className="rounded-xl border border-zinc-800 bg-zinc-950/40 p-4 text-sm" aria-live="polite">
        <p className="font-semibold text-white">Customers will see {cards.length} {noun}{cards.length === 1 ? '' : 's'}</p>
        {children}
        <p className="mt-1 text-zinc-400">{cards.length ? cards.map((c) => c.name).join(' · ') : empty}</p>
      </div>

      {error && <p role="alert" className="rounded-xl border border-red-800/60 bg-red-950/30 p-4 text-sm font-semibold text-red-200">{error}</p>}

      <div className="flex flex-col-reverse gap-2 border-t border-zinc-800 pt-4 sm:flex-row sm:justify-end">
        <button type="button" onClick={onDiscard} disabled={!dirty || saving}
          className="min-h-11 rounded-lg px-4 text-sm font-semibold text-zinc-300 hover:bg-zinc-800 disabled:opacity-40">Discard changes</button>
        <button type="button" onClick={onSave} disabled={!dirty || saving}
          className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-brand-red px-5 text-sm font-bold text-white hover:bg-red-700 disabled:opacity-40">
          {saving && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />} Publish {noun}s
        </button>
      </div>
    </>
  )
}
