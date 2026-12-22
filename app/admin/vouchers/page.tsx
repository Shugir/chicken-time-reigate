import AdminSidebar from '@/components/admin/admin-sidebar'
import { VouchersClient } from '@/components/admin/vouchers/VouchersClient'
import { SIGNUP_VOUCHER_DAYS } from '@/lib/vouchers/signup'

export default async function VouchersPage({ searchParams }: { searchParams: Promise<{ tab?: string | string[] }> }) {
  const { tab } = await searchParams
  return (
    <div className="min-h-screen bg-zinc-950 text-white">
      <AdminSidebar />
      <main className="min-w-0">
        <VouchersClient initialTab={String(tab ?? '')} signupDays={SIGNUP_VOUCHER_DAYS} />
      </main>
    </div>
  )
}
