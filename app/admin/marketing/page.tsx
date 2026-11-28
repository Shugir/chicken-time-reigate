import { getUserPermissions, hasPermission } from '@/lib/get-user-permissions'
import AccessDenied from '@/components/admin/access-denied'
import { getMarketingSettings, getStoreBasics } from '@/lib/marketing-settings-server'
import { MarketingTabs } from '@/components/admin/marketing/MarketingTabs'

export const dynamic = 'force-dynamic'

/**
 * Marketing and SEO settings.
 *
 * Server component: it gates on the same StoreSettings permission the rest of
 * the store configuration uses, and reads store_settings so the Business tab
 * can point at the existing hours editor instead of duplicating it.
 */
export default async function MarketingPage() {
  const perms = await getUserPermissions()
  if (!perms || !hasPermission(perms, 'StoreSettings')) {
    return <AccessDenied />
  }

  const [settings, store] = await Promise.all([getMarketingSettings(), getStoreBasics()])

  return (
    <MarketingTabs
      initial={settings}
      storeHours={store.business_hours}
      storeAddress={store.store_address}
      storePhone={store.contact_phone}
      storeEmail={store.contact_email}
    />
  )
}
