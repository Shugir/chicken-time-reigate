'use client'

import { useState } from 'react'
import { inputClass } from '@/components/admin/settings/settings-ui'
import { Choice, plural, quietButton } from './shared'

export interface TargetOption { id: string; name: string; hint: string; available: boolean; category?: string }

/**
 * Picks any number of deals or menu items. Select All and Clear All work on whatever the
 * search and category leave on screen, so "all the burgers" is one filter and one click.
 */
export function TargetPicker({ noun, options, chosen, onChange }: {
  noun: 'deal' | 'item'
  options: TargetOption[]
  chosen: string[]
  onChange: (ids: string[]) => void
}) {
  const [search, setSearch] = useState('')
  const [category, setCategory] = useState('')
  const [initial] = useState(chosen)

  const query = search.trim().toLowerCase()
  const filtered = Boolean(query || category)
  const categories = [...new Set(options.flatMap((o) => o.category ?? []))]
  // Switched-off ones only show when they were already part of the offer.
  const shown = options.filter((o) => (o.available || chosen.includes(o.id) || initial.includes(o.id))
    && o.name.toLowerCase().includes(query) && (!category || o.category === category))
  const shownIds = shown.map((o) => o.id)
  const add = shownIds.filter((id) => !chosen.includes(id))

  return (
    <div>
      <div className="mb-2 flex flex-col gap-2 sm:flex-row">
        <input type="search" aria-label={`Search ${noun}s`} placeholder={`Search ${noun}s`} className={`${inputClass} min-w-0 sm:flex-1`} value={search}
          onChange={(e) => setSearch(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault() }} />
        {categories.length > 1 && (
          <select aria-label="Category" className={`${inputClass} capitalize sm:w-44`} value={category} onChange={(e) => setCategory(e.target.value)}>
            <option value="">All categories</option>
            {categories.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        )}
      </div>
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <button type="button" className={quietButton} disabled={add.length === 0} onClick={() => onChange([...chosen, ...add])}>{filtered ? 'Select all shown' : 'Select All'}</button>
        <button type="button" className={quietButton} disabled={filtered ? add.length === shownIds.length : chosen.length === 0}
          onClick={() => onChange(filtered ? chosen.filter((id) => !shownIds.includes(id)) : [])}>
          {filtered ? 'Clear all shown' : 'Clear All'}
        </button>
        <p role="status" className="text-xs tabular-nums text-zinc-400">{plural(chosen.length, noun)} chosen</p>
      </div>
      <div className="grid max-h-80 gap-2 overflow-y-auto p-1 sm:grid-cols-2">
        {shown.map((o) => (
          <Choice key={o.id} type="checkbox" name={`${noun}s`} title={o.name} hint={`${o.hint}${o.available ? '' : ' · switched off'}`} checked={chosen.includes(o.id)}
            onChange={() => onChange(chosen.includes(o.id) ? chosen.filter((id) => id !== o.id) : [...chosen, o.id])} />
        ))}
        {shown.length === 0 && <p className="py-4 text-sm text-zinc-400">No {noun}s match.</p>}
      </div>
      <p className="mt-1.5 text-xs text-zinc-500">New {noun}s added later are not included until you choose them here.</p>
    </div>
  )
}
