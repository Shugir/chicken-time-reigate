'use client'

import { useState } from 'react'
import { ShoppingBag } from 'lucide-react'
import toast from 'react-hot-toast'
import { ModePicker, Section } from '@/components/admin/settings/settings-ui'
import {
  hiddenReason, MAX_CARDS, pickHomeProducts, validateProductChoice,
  type HomeCategory, type HomeItem, type ProductChoice, type ProductMode,
} from '@/lib/homepage/products'
import type { HomepageSettings } from '@/lib/homepage/server'
import { publish } from './HomepageClient'
import { CategoryPicker, ItemPicker, RowFooter } from './pickers'

const MODES: readonly { value: ProductMode; label: string; description: string }[] = [
  { value: 'products', label: 'Products I choose', description: 'Pick the products and their order.' },
  { value: 'categories', label: 'Whole categories', description: 'Shows products from the categories you tick, taking turns.' },
  { value: 'auto', label: 'Automatic', description: 'Shows a mix from the whole menu, products with a photo first.' },
]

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

      {mode === 'products' && (
        <ItemPicker noun="product" badges chosen={draft.products} onChange={(products) => update({ products })}
          groups={categories.map((c) => ({ value: c.slug, label: c.name }))}
          options={items.map((i) => ({
            id: i.id, name: i.name, price: `£${Number(i.price).toFixed(2)}`, group: (i.category ?? '').toLowerCase(),
            problem: hiddenReason(i, categories), photo: Boolean(i.image_url),
          }))} />
      )}
      {mode === 'categories' && (
        <CategoryPicker legend="Categories to show" chosen={draft.category_ids} onChange={(category_ids) => update({ category_ids })}
          categories={categories.map((c) => ({ ...c, count: items.filter((i) => !hiddenReason(i, [c])).length }))} />
      )}

      <RowFooter noun="product" cards={cards} empty="Nothing on the menu can be ordered, so this section is hidden."
        error={error} dirty={dirty} saving={saving} onSave={save} onDiscard={() => { setError(null); setDraft(saved) }}>
        {fellBack && cards.length > 0 && <p className="mt-1 text-amber-300">Nothing you chose can be ordered now, so the homepage uses the automatic mix until something can.</p>}
        <p className="mt-1 text-xs text-zinc-500">Up to {MAX_CARDS} are shown. Sold-out and hidden products are left out and return on their own.</p>
      </RowFooter>
    </Section>
  )
}
