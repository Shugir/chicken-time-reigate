'use client'

import Link from 'next/link'
import { useEffect, useState } from 'react'
import { AlertTriangle } from 'lucide-react'

/**
 * Reminds staff that the shop is closed to customers while they browse it.
 *
 * Only rendered for a signed-in staff member: customers never see it because, with
 * maintenance on, they never reach a storefront page at all — and with it off it is
 * pointless. Both reads are cheap and cached per mount.
 */
export function MaintenanceBanner() {
  const [show, setShow] = useState(false)

  useEffect(() => {
    let cancelled = false

    async function check() {
      try {
        const settings = await fetch('/api/store-settings', { cache: 'no-store' })
        if (!settings.ok) return
        const { maintenance_mode } = await settings.json() as { maintenance_mode?: boolean }
        if (maintenance_mode !== true) return

        const viewer = await fetch('/api/viewer', { cache: 'no-store' })
        if (!viewer.ok) return
        const { staff } = await viewer.json() as { staff?: boolean }
        if (!cancelled && staff === true) setShow(true)
      } catch {
        // A banner is not worth breaking a page load over.
      }
    }

    void check()
    return () => { cancelled = true }
  }, [])

  if (!show) return null

  return (
    <div
      role="status"
      className="bg-brand-red text-white px-4 py-2 text-center text-xs sm:text-sm font-semibold z-40"
    >
      <span className="inline-flex flex-wrap items-center justify-center gap-x-1.5 gap-y-1">
        <AlertTriangle size={14} aria-hidden="true" className="shrink-0" />
        Maintenance Mode is ON — Only admins can view this site
        <Link href="/admin/settings" className="underline underline-offset-2 hover:text-white/80 whitespace-nowrap">
          Manage settings
        </Link>
      </span>
    </div>
  )
}
