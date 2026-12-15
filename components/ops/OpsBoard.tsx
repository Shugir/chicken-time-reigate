'use client'

import { useState } from 'react'
import { ChefHat, Radio } from 'lucide-react'
import KitchenDashboard from '@/app/kitchen/page'
import DispatchPage from '@/app/admin/dispatch/page'
import type { OpsView } from '@/lib/ops/access'

const TABS: Record<OpsView, { label: string; Icon: typeof ChefHat }> = {
  kitchen: { label: 'Kitchen', Icon: ChefHat },
  dispatch: { label: 'Dispatch', Icon: Radio },
}

/**
 * /ops: the existing Kitchen and Dispatch screens under one switcher, so one installed
 * app covers the pass. Both boards are the very same components as /kitchen and
 * /admin/dispatch; only the active one is mounted, so only one set of alerts sounds.
 *
 * Both screens are `position: fixed; inset: 0`. The transform on the stage makes it their
 * containing block, so they fill the area under the switcher instead of covering it.
 */
export default function OpsBoard({ views, initial }: { views: OpsView[]; initial: OpsView }) {
  const [view, setView] = useState<OpsView>(initial)

  const select = (next: OpsView) => {
    setView(next)
    // Shallow: keeps the choice on reload without a server round trip.
    window.history.replaceState(null, '', `/ops?view=${next}`)
  }

  return (
    <div className="fixed inset-0 flex flex-col bg-[#0d0d0d]">
      {views.length > 1 && (
        <nav aria-label="Switch board" className="print:hidden shrink-0 flex gap-1 border-b border-white/10 bg-[#0a0a0a] px-2 py-1.5">
          {views.map((v) => {
            const { label, Icon } = TABS[v]
            const active = v === view
            return (
              <button
                key={v}
                type="button"
                onClick={() => select(v)}
                aria-current={active ? 'page' : undefined}
                className={`h-11 flex-1 sm:flex-none sm:min-w-40 inline-flex items-center justify-center gap-2 rounded-lg px-4 text-sm font-black transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-red ${
                  active ? 'bg-brand-red text-white' : 'text-white/60 hover:bg-white/10 hover:text-white'
                }`}
              >
                <Icon size={16} aria-hidden="true" /> {label}
              </button>
            )
          })}
        </nav>
      )}
      <div className="relative flex-1 min-h-0" style={{ transform: 'translateZ(0)' }}>
        {view === 'kitchen' ? <KitchenDashboard /> : <DispatchPage />}
      </div>
    </div>
  )
}
