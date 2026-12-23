'use client'

import { useCallback, useEffect, useState } from 'react'
import { Ticket } from 'lucide-react'
import type { Booklet } from '@/lib/vouchers/booklet'
import type { Campaign } from '@/lib/vouchers/campaign'
import type { IssueRequest } from '@/lib/vouchers/issuing'
import type { ShopDetails } from '@/lib/vouchers/print'
import { api, messageOf, TabList } from './shared'
import { AnalyticsTab } from './AnalyticsTab'
import { BookletsTab } from './BookletsTab'
import { CampaignsTab, type Catalogue } from './CampaignsTab'
import { IssueTab, type IssueFor } from './IssueTab'
import { InspectorTab } from './InspectorTab'

const TABS = [
  { id: 'campaigns', label: 'Campaigns' },
  { id: 'booklets', label: 'Booklets' },
  { id: 'issue', label: 'Issue & Batches' },
  { id: 'analytics', label: 'Analytics & ROI' },
  { id: 'inspector', label: 'Code Inspector' },
] as const
type TabId = (typeof TABS)[number]['id']

export function VouchersClient({ initialTab, signupDays, shop, canDelete }: {
  initialTab: string; signupDays: number; shop: ShopDetails
  /** Owners and admins only. The API refuses anyone else too. */
  canDelete: boolean
}) {
  const [tab, setTab] = useState<TabId>(TABS.find((t) => t.id === initialTab)?.id ?? 'campaigns')
  const [campaigns, setCampaigns] = useState<Campaign[] | null>(null)
  const [catalogue, setCatalogue] = useState<Catalogue>({ deals: [], items: [] })
  const [error, setError] = useState('')
  const [booklets, setBooklets] = useState<Booklet[] | null>(null)
  const [bookletError, setBookletError] = useState('')
  const [issueFor, setIssueFor] = useState<IssueFor>({ source: { type: 'campaign', id: '' }, request: 0 })
  const [deletions, setDeletions] = useState(0)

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
  const loadBooklets = useCallback(async () => {
    try {
      setBooklets((await api<{ booklets: Booklet[] }>('booklets')).booklets)
      setBookletError('')
    } catch (err) {
      setBookletError(messageOf(err))
    }
  }, [])
  // eslint-disable-next-line react-hooks/set-state-in-effect -- first load; state is set after the request
  useEffect(() => { void load(); void loadBooklets() }, [load, loadBooklets])

  // Deleting one thing can remove or switch off others, so every list is read again.
  async function deleted() {
    setDeletions((n) => n + 1)
    await Promise.all([load(), loadBooklets()])
  }

  function open(next: TabId) {
    setTab(next)
    window.history.replaceState(null, '', `?tab=${next}`)
  }

  function issue(source: IssueRequest['source']) {
    setIssueFor((last) => ({ source, request: last.request + 1 }))
    open('issue')
  }

  // Every panel stays mounted, so a half-filled form or a running email send survives a look at another tab.
  const panel = (id: TabId) => ({ role: 'tabpanel', id: `vouchers-panel-${id}`, 'aria-labelledby': `vouchers-tab-${id}`, hidden: tab !== id })
  return (
    <div className="max-w-7xl space-y-5 px-4 py-6 sm:px-8">
      <header>
        <h1 className="flex items-center gap-2 font-heading text-2xl font-black"><Ticket className="h-6 w-6 text-brand-red" aria-hidden="true" />Vouchers</h1>
        <p className="mt-1 text-sm text-zinc-400">Set up offers and booklets, issue them to customers or for print, and see what they bring in.</p>
      </header>

      <TabList label="Voucher sections" prefix="vouchers" tabs={TABS} value={tab} onChange={open} />

      <div {...panel('campaigns')}>
        <CampaignsTab campaigns={campaigns} catalogue={catalogue} error={error} signupDays={signupDays} reload={load}
          onIssue={(id) => issue({ type: 'campaign', id })} canDelete={canDelete} onDeleted={deleted} />
      </div>
      <div {...panel('booklets')}>
        <BookletsTab booklets={booklets} campaigns={campaigns} shop={shop} error={bookletError} reload={loadBooklets} onIssue={(id) => issue({ type: 'booklet', id })}
          canDelete={canDelete} onDeleted={deleted} />
      </div>
      <div {...panel('issue')}>
        <IssueTab campaigns={campaigns} booklets={booklets} issueFor={issueFor} onIssued={async () => { await Promise.all([load(), loadBooklets()]) }}
          canDelete={canDelete} deletions={deletions} onDeleted={deleted} />
      </div>
      <div {...panel('analytics')}><AnalyticsTab active={tab === 'analytics'} /></div>
      <div {...panel('inspector')}><InspectorTab canDelete={canDelete} onDeleted={deleted} /></div>
    </div>
  )
}
