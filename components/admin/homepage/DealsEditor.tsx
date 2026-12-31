'use client'

import { useState } from 'react'
import { Tag } from 'lucide-react'
import toast from 'react-hot-toast'
import { ModePicker, Section } from '@/components/admin/settings/settings-ui'
import {
  dealHiddenReason, dealPrice, pickHomeDeals, validateDealChoice,
  type DealChoice, type DealMode, type HomeDeal, type HomeDealCategory,
} from '@/lib/homepage/deals'
import { MAX_CARDS, type HomeItem } from '@/lib/homepage/products'
import type { HomepageSettings } from '@/lib/homepage/server'
import type { PriceBooster } from '@/lib/pricing/price-booster'
import { publish } from './HomepageClient'
import { CategoryPicker, ItemPicker, RowFooter } from './pickers'

const MODES: readonly { value: DealMode; label: string; description: string }[] = [
  { value: 'deals', label: 'Deals I choose', description: 'Pick the deals and their order.' },
  { value: 'categories', label: 'Whole deal categories', description: 'Shows deals from the categories you tick, taking turns.' },
  { value: 'auto', label: 'Automatic deals', description: 'Shows a mix of every deal that is on now.' },
  { value: 'off', label: 'No deals', description: 'Takes the deals section off the homepage.' },
]

/** Only the choice: the settings also carry the picture and the products. */
const choiceOf = ({ deals_mode, deal_ids, deal_category_ids }: DealChoice): DealChoice => ({ deals_mode, deal_ids, deal_category_ids })

export function DealsEditor({ settings, deals, categories, items, booster, onSaved }: {
  settings: HomepageSettings; deals: HomeDeal[]; categories: HomeDealCategory[]; items: HomeItem[]; booster: PriceBooster | null
  onSaved: (s: HomepageSettings) => void
}) {
  const [draft, setDraft] = useState<DealChoice>(() => choiceOf(settings))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [now] = useState(() => new Date())
  const saved = choiceOf(settings)
  const dirty = JSON.stringify(draft) !== JSON.stringify(saved)
  const mode = draft.deals_mode
  const cards = pickHomeDeals(draft, deals, categories, items, booster, now)
  const problemOf = (d: HomeDeal) => dealHiddenReason(d, categories, items, now)

  const update = (patch: Partial<DealChoice>) => { setError(null); setDraft((d) => ({ ...d, ...patch })) }

  async function save() {
    const check = validateDealChoice({ ...draft })
    if (!check.ok) return setError(check.error)
    setSaving(true)
    setError(null)
    try {
      const next = await publish(check.value)
      onSaved(next)
      setDraft(choiceOf(next))
      toast.success('The homepage deals are live')
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Section id="deals" icon={Tag} title="Deals row" description="The row of deals above the products. Names, photos and prices come from Deals.">
      <div>
        <p id="deals-mode" className="text-sm font-semibold text-zinc-200">What to show</p>
        <ModePicker name="deals_mode" labelledBy="deals-mode" options={MODES} value={mode} disabled={saving} onChange={(deals_mode) => update({ deals_mode })} />
      </div>

      {mode === 'deals' && (
        <ItemPicker noun="deal" chosen={draft.deal_ids.map((id) => ({ id, badge: null }))} onChange={(chosen) => update({ deal_ids: chosen.map((c) => c.id) })}
          groups={categories.map((c) => ({ value: c.id, label: `${c.section}: ${c.name}` }))}
          options={deals.map((d) => ({
            id: d.id, name: d.name, price: dealPrice(d, booster, now), group: d.category_id ?? '', problem: problemOf(d), photo: Boolean(d.image_url),
          }))} />
      )}
      {mode === 'categories' && (
        <CategoryPicker legend="Deal categories to show" chosen={draft.deal_category_ids} onChange={(deal_category_ids) => update({ deal_category_ids })}
          categories={categories.map((c) => ({ ...c, count: deals.filter((d) => d.category_id === c.id && !problemOf(d)).length }))} />
      )}

      <RowFooter noun="deal" cards={cards} empty={mode === 'off' ? 'The deals section is switched off.' : 'None of these deals can be ordered now, so the section is hidden until one can.'}
        error={error} dirty={dirty} saving={saving} onSave={save} onDiscard={() => { setError(null); setDraft(saved) }}>
        {mode !== 'off' && (
          <p className="mt-1 text-xs text-zinc-500">Up to {MAX_CARDS} are shown. Deals that are switched off, out of date or sold out are left out and return on their own.</p>
        )}
      </RowFooter>
    </Section>
  )
}
