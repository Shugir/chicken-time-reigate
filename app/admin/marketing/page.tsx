import AdminSidebar from '@/components/admin/admin-sidebar'
import AccessDenied from '@/components/admin/access-denied'
import { getUserPermissions, hasPermission } from '@/lib/get-user-permissions'
import { getActiveDealOptions, getMarketingSettings } from '@/lib/marketing-settings-server'
import { SocialTrackingForm } from '@/components/admin/marketing/SocialTrackingForm'

export const dynamic = 'force-dynamic'

/** Social & Tracking: profiles, WhatsApp, pixels, share preview and promo links. */
export default async function MarketingPage() {
  const perms = await getUserPermissions()
  if (!perms || !hasPermission(perms, 'Marketing')) {
    return <AccessDenied />
  }

  const [settings, deals] = await Promise.all([getMarketingSettings(), getActiveDealOptions()])

  return (
    <div className="min-h-screen bg-zinc-950 text-white">
      <AdminSidebar />
      <main className="min-w-0">
        <SocialTrackingForm initial={settings} deals={deals} />
      </main>
    </div>
  )
}
