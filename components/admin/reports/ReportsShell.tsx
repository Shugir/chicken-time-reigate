import type { ReactNode } from 'react'
import type { LucideIcon } from 'lucide-react'
import AdminSidebar from '@/components/admin/admin-sidebar'

/** Page frame shared by the Reports pages. */
export function ReportsShell({ icon: Icon, title, description, children }: {
  icon: LucideIcon
  title: string
  description: string
  children: ReactNode
}) {
  return (
    <div className="min-h-screen bg-zinc-950 text-white">
      <AdminSidebar />
      <main className="min-w-0 px-4 sm:px-8 py-6 space-y-5 max-w-6xl">
        <header>
          <h1 className="font-heading text-2xl font-black flex items-center gap-2">
            <Icon className="w-6 h-6 text-brand-red" aria-hidden="true" />{title}
          </h1>
          <p className="text-sm text-zinc-400 mt-1">{description}</p>
        </header>
        {children}
      </main>
    </div>
  )
}
