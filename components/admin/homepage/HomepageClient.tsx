'use client'

import { useEffect, useState } from 'react'
import { Loader2 } from 'lucide-react'
import type { HomeDeal, HomeDealCategory } from '@/lib/homepage/deals'
import type { HomeCategory, HomeItem } from '@/lib/homepage/products'
import type { HomepageSettings } from '@/lib/homepage/server'
import type { PriceBooster } from '@/lib/pricing/price-booster'
import { DealsEditor } from './DealsEditor'
import { HeroEditor } from './HeroEditor'
import { ProductsEditor } from './ProductsEditor'

interface Loaded {
  settings: HomepageSettings; items: HomeItem[]; categories: HomeCategory[]
  deals: HomeDeal[]; dealCategories: HomeDealCategory[]; booster: PriceBooster | null
}

/** Sends one change to the homepage. Throws with a message for staff. */
export async function publish(change: Partial<HomepageSettings>): Promise<HomepageSettings> {
  const res = await fetch('/api/admin/homepage', {
    method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(change),
  })
  const body = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(body.error ?? 'The homepage could not be saved. Please try again.')
  return body.settings
}

export function HomepageClient() {
  const [data, setData] = useState<Loaded | null>(null)
  const [error, setError] = useState<string | null>(null)

  function load() {
    fetch('/api/admin/homepage', { cache: 'no-store' })
      .then(async (res) => {
        const body = await res.json().catch(() => ({}))
        if (!res.ok) throw new Error(body.error)
        setData(body)
      })
      .catch((err) => setError((err as Error).message || 'The homepage settings could not be loaded.'))
  }
  useEffect(load, [])

  return (
    <div className="mx-auto max-w-5xl space-y-6 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
      <header>
        <h1 className="font-heading text-2xl font-bold text-white sm:text-3xl">HomePage</h1>
        <p className="mt-1 text-sm text-zinc-400">Choose the main picture, the deals and the products customers see on the homepage.</p>
      </header>

      {error ? (
        <div role="alert" className="rounded-2xl border border-red-800/60 bg-red-950/30 p-5 text-sm text-red-200">
          <p className="font-bold">{error}</p>
          <button onClick={() => { setError(null); load() }} className="mt-4 min-h-11 rounded-lg bg-zinc-800 px-4 font-semibold text-white hover:bg-zinc-700">Try again</button>
        </div>
      ) : !data ? (
        <p className="flex items-center gap-2 text-sm text-zinc-400"><Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Loading…</p>
      ) : (
        <>
          <HeroEditor saved={data.settings.hero_image} onSaved={(settings) => setData({ ...data, settings })} />
          <DealsEditor settings={data.settings} deals={data.deals} categories={data.dealCategories} items={data.items} booster={data.booster}
            onSaved={(settings) => setData({ ...data, settings })} />
          <ProductsEditor settings={data.settings} items={data.items} categories={data.categories}
            onSaved={(settings) => setData({ ...data, settings })} />
        </>
      )}
    </div>
  )
}
