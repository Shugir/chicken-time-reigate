import AdminSidebar from '@/components/admin/admin-sidebar'
import AccessDenied from '@/components/admin/access-denied'
import { getUserPermissions, hasPermission } from '@/lib/get-user-permissions'
import { getMarketingSettings } from '@/lib/marketing-settings-server'
import { SocialTrackingForm } from '@/components/admin/marketing/SocialTrackingForm'
import { imageModels, isDeepInfraConfigured, textModels } from '@/lib/ai/deepinfra'
import { getCampaignTargets } from '@/lib/marketing/campaigns-server'

export const dynamic = 'force-dynamic'

/** Social & Tracking: profiles, WhatsApp, pixels, the AI Campaign Studio and the default share card. */
export default async function MarketingPage() {
  const perms = await getUserPermissions()
  if (!perms || !hasPermission(perms, 'Marketing')) {
    return <AccessDenied />
  }

  const [settings, targets] = await Promise.all([getMarketingSettings(), getCampaignTargets()])

  return (
    <div className="min-h-screen bg-zinc-950 text-white">
      <AdminSidebar />
      <main className="min-w-0">
        <SocialTrackingForm
          initial={settings}
          studio={{ ...targets, aiEnabled: isDeepInfraConfigured(), textModels: textModels(), imageModels: imageModels() }}
        />
      </main>
    </div>
  )
}
