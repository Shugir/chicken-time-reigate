import AdminSidebar from '@/components/admin/admin-sidebar'
import { RefundsClient } from '@/components/admin/refunds/RefundsClient'

export default async function RefundsPage({ searchParams }: { searchParams: Promise<{ q?: string | string[]; view?: string | string[] }> }) {
  // For links from other pages: ?q=E470A1 opens on that order, ?view=failed on failed refunds.
  const { q, view } = await searchParams
  return (
    <div className="min-h-screen bg-zinc-950 text-white">
      <AdminSidebar />
      <main className="min-w-0">
        <RefundsClient initialSearch={typeof q === 'string' ? q : ''} showFailed={view === 'failed'} />
      </main>
    </div>
  )
}
