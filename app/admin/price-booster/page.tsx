import AdminSidebar from '@/components/admin/admin-sidebar'
import { PriceBoosterClient } from '@/components/admin/price-booster/PriceBoosterClient'

export default function PriceBoosterPage() {
  return (
    <div className="min-h-screen bg-zinc-950 text-white">
      <AdminSidebar />
      <main className="min-w-0">
        <PriceBoosterClient />
      </main>
    </div>
  )
}
