import AdminSidebar from '@/components/admin/admin-sidebar'
import AccessDenied from '@/components/admin/access-denied'
import { getUserPermissions, hasPermission } from '@/lib/get-user-permissions'
import { getActiveDealOptions, getMarketingSettings } from '@/lib/marketing-settings-server'
import { SocialTrackingForm } from '@/components/admin/marketing/SocialTrackingForm'
import { getMenuItemOptions } from '@/lib/ai/marketing-context-server'
import { isDeepInfraConfigured } from '@/lib/ai/deepinfra'

export const dynamic = 'force-dynamic'

/** Social & Tracking: profiles, WhatsApp, pixels, share preview and promo links. */
export default async function MarketingPage() {
  const perms = await getUserPermissions()
  if (!perms || !hasPermission(perms, 'Marketing')) {
    return <AccessDenied />
  }

  const [settings, deals, menuItems] = await Promise.all([getMarketingSettings(), getActiveDealOptions(), getMenuItemOptions()])

  return (
    <div className="min-h-screen bg-zinc-950 text-white">
      <AdminSidebar />
      <main className="min-w-0">
        <SocialTrackingForm initial={settings} deals={deals} menuItems={menuItems} aiEnabled={isDeepInfraConfigured()} />
      </main>
    </div>
  )
}
