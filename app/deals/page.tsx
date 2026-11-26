import { Suspense } from 'react'
import { DealsCartShell } from '@/components/Deals/DealsCartShell'
import { DealBrowser } from '@/components/Deals/DealBrowser'
import { getDealTree } from '@/lib/deal-tree-server'

export const dynamic = 'force-dynamic'

/**
 * Every section's deals on one page, stacked in pure black edge to edge and
 * jumped between by the section strip. Cards link to /order/deal/[id], so the
 * picker and cart are unchanged.
 */
export default async function DealsPage() {
  const sections = await getDealTree()

  return (
    <DealsCartShell>
      <div className="min-h-screen bg-[#171515]">
        <h1 className="sr-only">Deals</h1>
        <div className="mx-auto max-w-[1440px] overflow-x-clip px-3 py-5 sm:px-6 sm:py-6">
          <Suspense fallback={<div className="h-11 animate-pulse rounded-lg bg-zinc-800" aria-hidden="true" />}>
            <DealBrowser sections={sections} />
          </Suspense>
        </div>
      </div>
    </DealsCartShell>
  )
}
