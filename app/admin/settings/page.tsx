import AdminSidebar from '@/components/admin/admin-sidebar'
import { StoreSettingsClient } from '@/components/admin/settings/StoreSettingsClient'

export default function SettingsPage() {
  return (
    <div className="min-h-screen bg-zinc-950 text-white">
      <AdminSidebar />
      <main className="min-w-0">
        <StoreSettingsClient />
      </main>
    </div>
  )
}
