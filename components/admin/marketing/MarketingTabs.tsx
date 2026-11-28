'use client'

import { useState } from 'react'
import AdminSidebar from '@/components/admin/admin-sidebar'
import { BusinessTab } from './BusinessTab'
import { SeoTab } from './SeoTab'
import { AnalyticsTab } from './AnalyticsTab'
import type { MarketingSettings } from '@/lib/marketing-settings'
import type { BusinessHours } from '@/lib/store-status'

type TabId = 'business' | 'seo' | 'analytics'

const TABS: Array<{ id: TabId; label: string; hint: string }> = [
  { id: 'business',  label: 'Business & AEO', hint: 'Address, phone, FAQ' },
  { id: 'seo',       label: 'SEO Overrides',  hint: 'Titles, descriptions, share image' },
  { id: 'analytics', label: 'Analytics',      hint: 'Search Console, GA4, future tags' },
]

export function MarketingTabs({
  initial,
  storeHours,
  storeAddress,
  storePhone,
  storeEmail,
}: {
  initial: MarketingSettings
  storeHours: BusinessHours | null
  storeAddress: string | null
  storePhone: string | null
  storeEmail: string | null
}) {
  const [tab, setTab] = useState<TabId>('business')

  return (
    <div className="min-h-screen bg-zinc-950 text-white flex">
      <AdminSidebar />

      <main className="flex-1 flex flex-col min-w-0">
        <header className="flex items-center px-4 sm:px-8 py-5 border-b border-zinc-800 bg-zinc-900/50">
          <div className="min-w-0">
            <h1 className="text-xl font-bold text-white">Marketing &amp; SEO</h1>
            <p className="text-sm text-zinc-500 mt-0.5">
              Structured data, search overrides and optional analytics
            </p>
          </div>
        </header>

        <div className="flex-1 min-w-0 px-4 sm:px-8 py-6 overflow-auto">
          <div className="max-w-3xl">
            {/* Tabs: role=tablist with arrow-key support so the panel is keyboard reachable */}
            <div
              role="tablist"
              aria-label="Marketing settings sections"
              className="flex flex-wrap gap-1 border-b border-zinc-800 mb-6"
            >
              {TABS.map(({ id, label, hint }) => {
                const selected = tab === id
                return (
                  <button
                    key={id}
                    role="tab"
                    id={`marketing-tab-${id}`}
                    aria-selected={selected}
                    aria-controls={`marketing-panel-${id}`}
                    tabIndex={selected ? 0 : -1}
                    onClick={() => setTab(id)}
                    onKeyDown={(e) => {
                      if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return
                      e.preventDefault()
                      const i = TABS.findIndex((t) => t.id === id)
                      const next = TABS[(i + (e.key === 'ArrowRight' ? 1 : -1) + TABS.length) % TABS.length]
                      setTab(next.id)
                      document.getElementById(`marketing-tab-${next.id}`)?.focus()
                    }}
                    className={`min-h-[44px] px-4 pb-3 pt-2 text-left text-sm font-semibold rounded-t-lg transition-colors border-b-2 -mb-px ${
                      selected
                        ? 'text-white border-brand-red'
                        : 'text-zinc-500 border-transparent hover:text-zinc-300'
                    }`}
                  >
                    <span className="block">{label}</span>
                    <span className="block text-[11px] font-normal text-zinc-500 mt-0.5">{hint}</span>
                  </button>
                )
              })}
            </div>

            <div
              role="tabpanel"
              id={`marketing-panel-${tab}`}
              aria-labelledby={`marketing-tab-${tab}`}
              tabIndex={0}
              className="focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-zinc-600 rounded-lg"
            >
              {tab === 'business' && (
                <BusinessTab
                  initial={initial}
                  storeHours={storeHours}
                  storeAddress={storeAddress}
                  storePhone={storePhone}
                  storeEmail={storeEmail}
                />
              )}
              {tab === 'seo' && <SeoTab initial={initial} />}
              {tab === 'analytics' && <AnalyticsTab initial={initial} />}
            </div>
          </div>
        </div>
      </main>
    </div>
  )
}
