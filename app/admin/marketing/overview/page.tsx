import { Suspense } from 'react'
import AdminSidebar from '@/components/admin/admin-sidebar'
import AccessDenied from '@/components/admin/access-denied'
import { OverviewPanels, VisibilityLoading, VisibilitySnapshot } from '@/components/admin/marketing/MarketingOverview'
import { getUserPermissions, hasPermission } from '@/lib/get-user-permissions'
import { getMarketingSettings } from '@/lib/marketing-settings-server'
import { TREND_MODES } from '@/lib/marketing/overview'
import { loadMarketingOverview } from '@/lib/marketing/overview-server'
import { sanitizeGa4Id, sanitizeGtmId, sanitizePixelId, sanitizeTikTokId } from '@/lib/seo/analytics'

export const dynamic = 'force-dynamic'

export default async function MarketingOverviewPage({ searchParams }: { searchParams: Promise<{ trend?: string | string[] }> }) {
  const perms = await getUserPermissions()
  if (!perms || !hasPermission(perms, 'Marketing')) return <AccessDenied />

  const [{ trend }, data, settings] = await Promise.all([searchParams, loadMarketingOverview(), getMarketingSettings()])
  const tags = [
    { name: 'Google Analytics 4', on: !!sanitizeGa4Id(settings.ga4_measurement_id) },
    { name: 'Google Tag Manager', on: !!sanitizeGtmId(settings.gtm_container_id) },
    { name: 'Meta Pixel', on: !!sanitizePixelId(settings.meta_pixel_id) },
    { name: 'TikTok Pixel', on: !!sanitizeTikTokId(settings.tiktok_pixel_id) },
  ]

  return (
    <div className="min-h-screen bg-zinc-950 text-white">
      <AdminSidebar />
      <main className="min-w-0">
        <header className="border-b border-zinc-800 bg-zinc-900/40 px-4 pb-4 pt-6 sm:px-6 lg:px-8">
          <div className="mx-auto max-w-5xl">
            <h1 className="text-xl font-bold text-white sm:text-2xl">Marketing Overview</h1>
            <p className="mt-1 text-sm text-zinc-400">Who visits, who orders, which offers work, and whether search engines and AI assistants can read the site.</p>
          </div>
        </header>
        <div className="px-4 py-6 sm:px-6 lg:px-8">
          <div className="mx-auto max-w-5xl space-y-4">
            <OverviewPanels data={data} mode={TREND_MODES.find((m) => m === trend) ?? 'day'} tags={tags} />
            <Suspense fallback={<VisibilityLoading />}><VisibilitySnapshot /></Suspense>
          </div>
        </div>
      </main>
    </div>
  )
}
