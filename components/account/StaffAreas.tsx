import Link from 'next/link'
import { Bike, ChefHat, LayoutDashboard } from 'lucide-react'
import { getUserPermissions } from '@/lib/get-user-permissions'
import { staffAreas, type StaffArea } from '@/lib/staff/areas'

const ICON: Record<StaffArea['key'], typeof Bike> = { admin: LayoutDashboard, kitchen: ChefHat, driver: Bike }

/**
 * Staff only: a button to each area they may open. Customers get nothing. Hidden in the
 * installed customer app, which stays on the public site; staff have their own apps there.
 */
export default async function StaffAreas() {
  const areas = staffAreas(await getUserPermissions())
  if (areas.length === 0) return null
  return (
    <div className="installed:hidden bg-white dark:bg-[#0f0d0d]">
      <nav aria-label="Staff areas" className="mx-auto flex max-w-6xl flex-wrap items-center gap-2 px-4 pt-6 sm:px-6">
        <span className="w-full text-sm font-semibold text-zinc-600 dark:text-zinc-400 sm:mr-2 sm:w-auto">Staff areas</span>
        {areas.map(({ key, label, href }) => {
          const Icon = ICON[key]
          return (
            <Link
              key={key}
              href={href}
              className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-zinc-300 px-4 text-sm font-semibold text-brand-dark transition-colors hover:bg-zinc-100 dark:border-white/12 dark:bg-[#171515] dark:text-white dark:hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-red"
            >
              <Icon size={16} className="text-brand-red dark:text-red-400" aria-hidden="true" /> {label}
            </Link>
          )
        })}
      </nav>
    </div>
  )
}
