import type { Metadata } from 'next'
import { Suspense } from 'react'
import DealDetailClient from '@/components/Deals/DealDetailClient'
import { loadSeoContext, pageMetadata } from '@/lib/seo/page-seo'

export const dynamic = 'force-dynamic'

export async function generateMetadata({ params }: { params: Promise<{ dealId: string }> }): Promise<Metadata> {
  // The deal name lives in Supabase, not the URL, so a generic title is used here and
  // the client upgrades it once the deal has loaded.
  const { dealId } = await params
  const context = await loadSeoContext()
  return pageMetadata(
    {
      path: `/deals/${dealId}`,
      title: 'Deal & Bundle',
      description:
        'Build your Chicken Time Reigate deal: choose your chicken, sides and drink, then add it to your order for delivery or collection.',
      image: context.settings.default_og_image_url,
    },
    context,
  )
}

/** Mirrors the client's own loading shell so the Suspense boundary does not flash a blank page. */
function DealDetailSkeleton() {
  return (
    <div className="mx-auto max-w-6xl animate-pulse px-4 py-8 sm:px-6" role="status" aria-busy="true" aria-label="Loading deal">
      <div className="mb-6 h-5 w-32 rounded bg-zinc-200" />
      <div className="grid gap-8 lg:grid-cols-12">
        <div className="space-y-4 lg:col-span-8">
          <div className="h-64 rounded-3xl bg-zinc-200" />
          <div className="h-40 rounded-2xl bg-zinc-200" />
        </div>
        <div className="h-72 rounded-2xl bg-zinc-200 lg:col-span-4" />
      </div>
    </div>
  )
}

/**
 * Deal detail. `DealDetailClient` reads `useParams()` and `useSearchParams()`, so it
 * must sit inside a Suspense boundary for Next 16 to prerender this route.
 */
export default function DealDetailPage() {
  return (
    <Suspense fallback={<DealDetailSkeleton />}>
      <DealDetailClient />
    </Suspense>
  )
}
