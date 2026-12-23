import AdminSidebar from '@/components/admin/admin-sidebar'
import { VouchersClient } from '@/components/admin/vouchers/VouchersClient'
import { getUserPermissions, isOwnerOrAdmin } from '@/lib/get-user-permissions'
import { getStoreBasics } from '@/lib/marketing-settings-server'
import { SIGNUP_VOUCHER_DAYS } from '@/lib/vouchers/signup'

export default async function VouchersPage({ searchParams }: { searchParams: Promise<{ tab?: string | string[] }> }) {
  const [{ tab }, store, perms] = await Promise.all([searchParams, getStoreBasics(), getUserPermissions()])
  return (
    <div className="min-h-screen bg-zinc-950 text-white">
      <AdminSidebar />
      <main className="min-w-0">
        <VouchersClient initialTab={String(tab ?? '')} signupDays={SIGNUP_VOUCHER_DAYS} canDelete={!!perms && isOwnerOrAdmin(perms)}
          shop={{ address: store.store_address, phone: store.contact_phone, logoUrl: store.logo_url }} />
      </main>
    </div>
  )
}
