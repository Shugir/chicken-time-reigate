import { getUserPermissions, hasPermission } from '@/lib/get-user-permissions'
import AccessDenied from '@/components/admin/access-denied'
import { getMarketingSettings, getStoreBasics } from '@/lib/marketing-settings-server'
import { MarketingTabs } from '@/components/admin/marketing/MarketingTabs'
import { listFaqs } from '@/lib/marketing/faqs-server'
import { isDeepInfraConfigured } from '@/lib/ai/deepinfra'

export const dynamic = 'force-dynamic'

/**
 * SEO, AEO & GEO: Search & AI (meta tags, GEO profile, crawlers, FAQs), plus the
 * Business and SEO Overrides tabs moved here from /admin/marketing.
 *
 * Server component: it gates on the Marketing permission (owners always pass),
 * and reads store_settings so the Business tab can point at the existing hours
 * editor instead of duplicating it.
 */
export default async function MarketingSeoPage() {
  const perms = await getUserPermissions()
  if (!perms || !hasPermission(perms, 'Marketing')) {
    return <AccessDenied />
  }

  const [settings, store, faqs] = await Promise.all([getMarketingSettings(), getStoreBasics(), listFaqs()])

  return (
    <MarketingTabs
      initial={settings}
      storeHours={store.business_hours}
      storeAddress={store.store_address}
      storePhone={store.contact_phone}
      storeEmail={store.contact_email}
      faqs={faqs.ok ? faqs.data : []}
      aiEnabled={isDeepInfraConfigured()}
    />
  )
}
