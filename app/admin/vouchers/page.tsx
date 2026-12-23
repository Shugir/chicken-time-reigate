import AdminSidebar from '@/components/admin/admin-sidebar'
import { VouchersClient } from '@/components/admin/vouchers/VouchersClient'
import { getStoreBasics } from '@/lib/marketing-settings-server'
import { SIGNUP_VOUCHER_DAYS } from '@/lib/vouchers/signup'

export default async function VouchersPage({ searchParams }: { searchParams: Promise<{ tab?: string | string[] }> }) {
  const [{ tab }, store] = await Promise.all([searchParams, getStoreBasics()])
  return (
    <div className="min-h-screen bg-zinc-950 text-white">
      <AdminSidebar />
      <main className="min-w-0">
        <VouchersClient initialTab={String(tab ?? '')} signupDays={SIGNUP_VOUCHER_DAYS}
          shop={{ address: store.store_address, phone: store.contact_phone, logoUrl: store.logo_url }} />
      </main>
    </div>
  )
}
