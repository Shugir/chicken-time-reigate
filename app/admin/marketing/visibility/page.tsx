import AdminSidebar from '@/components/admin/admin-sidebar'
import AccessDenied from '@/components/admin/access-denied'
import { getUserPermissions, hasPermission } from '@/lib/get-user-permissions'
import { collectVisibilityAudit } from '@/lib/marketing/visibility-audit-server'
import { VisibilityAudit } from '@/components/admin/marketing/VisibilityAudit'

export const dynamic = 'force-dynamic'

/** Live technical visibility audit: what search engines and AI assistants can read. */
export default async function MarketingVisibilityPage() {
  const perms = await getUserPermissions()
  if (!perms || !hasPermission(perms, 'Marketing')) {
    return <AccessDenied />
  }

  const audit = await collectVisibilityAudit()

  return (
    <div className="min-h-screen bg-zinc-950 text-white">
      <AdminSidebar />
      <main className="min-w-0">
        <header className="px-4 sm:px-6 lg:px-8 pt-6 pb-4 border-b border-zinc-800 bg-zinc-900/40">
          <div className="mx-auto max-w-5xl">
            <h1 className="text-xl sm:text-2xl font-bold text-white">AI Visibility Check</h1>
            <p className="text-sm text-zinc-400 mt-1">
              A live technical audit of what Google and AI assistants can read about Chicken Time Reigate. No estimates: every check reads the real settings and generated files.
            </p>
          </div>
        </header>
        <VisibilityAudit initial={audit} />
      </main>
    </div>
  )
}
