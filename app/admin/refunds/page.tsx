import AdminSidebar from '@/components/admin/admin-sidebar'
import { RefundsClient } from '@/components/admin/refunds/RefundsClient'

export default async function RefundsPage({ searchParams }: { searchParams: Promise<{ q?: string | string[] }> }) {
  // /admin/refunds?q=E470A1 opens on that order, for links from other pages.
  const { q } = await searchParams
  return (
    <div className="min-h-screen bg-zinc-950 text-white">
      <AdminSidebar />
      <main className="min-w-0">
        <RefundsClient initialSearch={typeof q === 'string' ? q : ''} />
      </main>
    </div>
  )
}
