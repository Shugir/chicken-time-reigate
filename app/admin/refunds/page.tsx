import AdminSidebar from '@/components/admin/admin-sidebar'
import { RefundsClient } from '@/components/admin/refunds/RefundsClient'

export default function RefundsPage() {
  return (
    <div className="min-h-screen bg-zinc-950 text-white">
      <AdminSidebar />
      <main className="min-w-0">
        <RefundsClient />
      </main>
    </div>
  )
}
