import { Sparkles } from 'lucide-react'
import AdminSidebar from '@/components/admin/admin-sidebar'
import AccessDenied from '@/components/admin/access-denied'
import { getUserPermissions, hasPermission } from '@/lib/get-user-permissions'

export const dynamic = 'force-dynamic'

/** Placeholder until the AI visibility checker ships. */
export default async function MarketingVisibilityPage() {
  const perms = await getUserPermissions()
  if (!perms || !hasPermission(perms, 'Marketing')) {
    return <AccessDenied />
  }

  return (
    <div className="min-h-screen bg-zinc-950 text-white">
      <AdminSidebar />
      <main className="min-w-0">
        <header className="px-4 sm:px-6 lg:px-8 pt-6 pb-4 border-b border-zinc-800 bg-zinc-900/40">
          <div className="mx-auto max-w-5xl">
            <h1 className="text-xl sm:text-2xl font-bold text-white">AI Visibility Check</h1>
            <p className="text-sm text-zinc-400 mt-1">See how AI assistants describe Chicken Time Reigate.</p>
          </div>
        </header>
        <div className="mx-auto max-w-5xl px-4 sm:px-6 lg:px-8 py-6">
          <section aria-labelledby="visibility-soon" className="bg-zinc-900 border border-zinc-800 rounded-2xl px-4 py-10 sm:px-6 sm:py-14 flex flex-col items-center text-center">
            <span className="w-12 h-12 rounded-xl bg-zinc-800 flex items-center justify-center">
              <Sparkles className="w-6 h-6 text-zinc-300" aria-hidden="true" />
            </span>
            <span className="mt-4 inline-flex items-center rounded-full px-2.5 py-1 text-xs font-bold uppercase tracking-wide ring-1 ring-inset bg-zinc-800 text-zinc-300 ring-zinc-700">
              Coming soon
            </span>
            <h2 id="visibility-soon" className="mt-3 text-base font-bold text-white">Check what AI search says about you</h2>
            <p className="mt-2 max-w-prose text-sm text-zinc-400">
              More people now ask ChatGPT, Google AI Overviews and similar assistants where to eat. This check will ask
              them common questions such as &ldquo;best fried chicken in Reigate&rdquo;, show whether Chicken Time is
              mentioned and whether the details are right, and suggest what to fix in your SEO, AEO &amp; GEO settings.
            </p>
          </section>
        </div>
      </main>
    </div>
  )
}
