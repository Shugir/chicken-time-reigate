import AdminSidebar from '@/components/admin/admin-sidebar'
import { CustomersClient } from '@/components/admin/customers/CustomersClient'

export default function CustomersPage() {
  return (
    <div className="min-h-screen bg-zinc-950 text-white">
      <AdminSidebar />
      <main className="min-w-0">
        <CustomersClient />
      </main>
    </div>
  )
}
