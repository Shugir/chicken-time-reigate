'use client'

import { useCallback, useEffect, useState } from 'react'
import { Ticket } from 'lucide-react'
import type { Campaign } from '@/lib/vouchers/campaign'
import { api, messageOf } from './shared'
import { CampaignsTab, type Catalogue } from './CampaignsTab'
import { IssueTab } from './IssueTab'
import { InspectorTab } from './InspectorTab'

const TABS = [
  { id: 'campaigns', label: 'Campaigns' },
  { id: 'issue', label: 'Issue & Batches' },
  { id: 'inspector', label: 'Code Inspector' },
] as const
type TabId = (typeof TABS)[number]['id']

export function VouchersClient({ initialTab, signupDays }: { initialTab: string; signupDays: number }) {
  const [tab, setTab] = useState<TabId>(TABS.find((t) => t.id === initialTab)?.id ?? 'campaigns')
  const [campaigns, setCampaigns] = useState<Campaign[] | null>(null)
  const [catalogue, setCatalogue] = useState<Catalogue>({ deals: [], items: [] })
  const [error, setError] = useState('')
  const [issueFor, setIssueFor] = useState({ campaignId: '', request: 0 })

  const load = useCallback(async () => {
    try {
      const data = await api<{ campaigns: Campaign[] } & Catalogue>('campaigns')
      setCampaigns(data.campaigns)
      setCatalogue({ deals: data.deals, items: data.items })
      setError('')
    } catch (err) {
      setError(messageOf(err))
    }
  }, [])
  // eslint-disable-next-line react-hooks/set-state-in-effect -- first load; state is set after the request
  useEffect(() => { void load() }, [load])

  function open(next: TabId) {
    setTab(next)
    window.history.replaceState(null, '', `?tab=${next}`)
  }
  function onTabKey(e: React.KeyboardEvent) {
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
    if (!step) return
    const next = TABS[(TABS.findIndex((t) => t.id === tab) + step + TABS.length) % TABS.length].id
    open(next)
    document.getElementById(`tab-${next}`)?.focus()
  }

  // Every panel stays mounted, so a half-filled form or a running email send survives a look at another tab.
  const panel = (id: TabId) => ({ role: 'tabpanel', id: `panel-${id}`, 'aria-labelledby': `tab-${id}`, hidden: tab !== id })
  return (
    <div className="max-w-7xl space-y-5 px-4 py-6 sm:px-8">
      <header>
        <h1 className="flex items-center gap-2 font-heading text-2xl font-black"><Ticket className="h-6 w-6 text-brand-red" aria-hidden="true" />Vouchers</h1>
        <p className="mt-1 text-sm text-zinc-400">Set up offers, issue codes to customers or for print, and look up any code.</p>
      </header>

      <div role="tablist" aria-label="Voucher sections" onKeyDown={onTabKey} className="flex flex-wrap gap-2">
        {TABS.map((t) => (
          <button key={t.id} id={`tab-${t.id}`} type="button" role="tab" aria-selected={tab === t.id} aria-controls={`panel-${t.id}`}
            tabIndex={tab === t.id ? 0 : -1} onClick={() => open(t.id)}
            className={`min-h-11 rounded-lg border px-3.5 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-red focus-visible:ring-offset-2 focus-visible:ring-offset-zinc-950 ${
              tab === t.id ? 'border-brand-red bg-brand-red text-white' : 'border-white/10 text-zinc-300 hover:bg-white/5'}`}>
            {t.label}
          </button>
        ))}
      </div>

      <div {...panel('campaigns')}>
        <CampaignsTab campaigns={campaigns} catalogue={catalogue} error={error} signupDays={signupDays} reload={load}
          onIssue={(id) => { setIssueFor((last) => ({ campaignId: id, request: last.request + 1 })); open('issue') }} />
      </div>
      <div {...panel('issue')}>
        <IssueTab campaigns={campaigns} issueFor={issueFor} onIssued={load} />
      </div>
      <div {...panel('inspector')}><InspectorTab /></div>
    </div>
  )
}
