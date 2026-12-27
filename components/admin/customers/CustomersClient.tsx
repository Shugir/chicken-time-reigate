'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import toast from 'react-hot-toast'
import { ChevronLeft, ChevronRight, Contact, Download, Loader2, Search } from 'lucide-react'
import { Field, inputClass } from '@/components/admin/settings/settings-ui'
import { Alert, Empty, messageOf, plural, quietButton, request, Skeleton, ukDay } from '@/components/admin/vouchers/shared'
import {
  MARKETING_FILTERS, ORDER_FILTERS, SORTS, STATUS_FILTERS, type CustomerRow, type Tier,
} from '@/lib/customers/console'
import { londonToday } from '@/lib/reports/periods'
import { pounds } from '@/lib/vouchers/campaign'
import { CustomerPanel } from './CustomerPanel'
import { CustomerBadges } from './parts'

interface Found { customers: CustomerRow[]; total: number; page: number; pages: number; tiers: Tier[] }
const START = { q: '', orders: 'all', tier: '', marketing: 'all', status: 'all', sort: 'recent' }
type Filters = typeof START

export function CustomersClient() {
  const [typed, setTyped] = useState('')
  const [filters, setFilters] = useState(START)
  const [page, setPage] = useState(1)
  const [data, setData] = useState<Found | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [exporting, setExporting] = useState(false)
  const [openId, setOpenId] = useState<string | null>(null)
  const latest = useRef(0)

  const load = useCallback(async () => {
    const mine = ++latest.current
    setLoading(true)
    try {
      const found = await request<Found>('/api/admin/customers', 'POST', { ...filters, page })
      // A slower, older answer never replaces a newer one.
      if (mine !== latest.current) return
      setData(found)
      setError('')
    } catch (err) {
      if (mine === latest.current) setError(messageOf(err))
    } finally {
      if (mine === latest.current) setLoading(false)
    }
  }, [filters, page])

  useEffect(() => {
    void load()
  }, [load])

  const change = useCallback((next: Partial<Filters>) => { setFilters((f) => ({ ...f, ...next })); setPage(1) }, [])

  // Type to search, once typing pauses
  useEffect(() => {
    if (typed.trim() === filters.q) return
    const timer = setTimeout(() => change({ q: typed.trim() }), 350)
    return () => clearTimeout(timer)
  }, [typed, filters.q, change])

  async function exportCsv() {
    setExporting(true)
    try {
      const res = await fetch('/api/admin/customers/export', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...filters, q: typed.trim() }),
      }).catch(() => { throw new Error('No connection. Check the internet and try again.') })
      if (!res.ok) throw new Error((await res.json().catch(() => null))?.error ?? 'The export failed. Please try again.')
      const url = URL.createObjectURL(await res.blob())
      Object.assign(document.createElement('a'), { href: url, download: `customers-${londonToday(new Date())}.csv` }).click()
      URL.revokeObjectURL(url)
    } catch (err) {
      toast.error(messageOf(err))
    } finally {
      setExporting(false)
    }
  }

  const select = (id: keyof Filters, label: string, options: readonly { id: string; label: string }[]) => (
    <Field id={`filter-${id}`} label={label}>
      <select id={`filter-${id}`} className={inputClass} value={filters[id]} onChange={(e) => change({ [id]: e.target.value })}>
        {options.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
      </select>
    </Field>
  )
  const filtered = JSON.stringify({ ...filters, sort: '' }) !== JSON.stringify({ ...START, sort: '' })
  const closePanel = useCallback(() => setOpenId(null), [])

  return (
    <>
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-white/8 px-4 py-5 sm:px-8">
        <div className="min-w-0">
          <h1 className="flex items-center gap-3 font-heading text-xl font-bold sm:text-2xl">
            <Contact className="h-5 w-5 text-brand-red" aria-hidden="true" />Customers
          </h1>
          <p className="mt-1 text-sm text-zinc-400">Find a customer, then manage their account, points, vouchers and orders.</p>
        </div>
        <button type="button" className={quietButton} onClick={() => void exportCsv()} disabled={exporting || !data?.total}>
          {exporting ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Download className="h-4 w-4" aria-hidden="true" />}Export CSV
        </button>
      </header>

      <div className="space-y-3 border-b border-white/8 px-4 py-4 sm:px-8">
        <label className="relative block">
          <span className="sr-only">Search customers</span>
          <Search className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" aria-hidden="true" />
          <input type="search" value={typed} onChange={(e) => setTyped(e.target.value)} maxLength={100}
            placeholder="Name, email, phone, postcode or order ref" className={`${inputClass} pl-10`} />
        </label>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 2xl:grid-cols-5">
          {select('orders', 'Orders', ORDER_FILTERS)}
          {select('tier', 'Loyalty tier', [{ id: '', label: 'Any tier' }, ...(data?.tiers ?? []).map((t) => ({ id: t.id, label: t.name }))])}
          {select('marketing', 'Email marketing', MARKETING_FILTERS)}
          {select('status', 'Account', STATUS_FILTERS)}
          {select('sort', 'Sort by', SORTS)}
        </div>
      </div>

      <div className="space-y-4 px-4 py-6 sm:px-8">
        <div className="flex min-h-11 flex-wrap items-center justify-between gap-3">
          <p role="status" className="text-sm tabular-nums text-zinc-400">
            {data ? plural(data.total, 'customer') : 'Loading customers…'}{data && loading && ', updating…'}
          </p>
          {filtered && <button type="button" className={quietButton} onClick={() => { setTyped(''); change(START) }}>Clear search and filters</button>}
        </div>
        {error && <Alert>{error} <button type="button" className="min-h-11 font-bold text-white underline" onClick={() => void load()}>Try again</button></Alert>}
        {!data ? !error && <Skeleton /> : data.customers.length === 0 ? (
          <Empty>
            {filtered ? 'No customers match. Orders placed as a guest have no account, so look for those in Orders or Receipts.' : 'No customers have signed up yet.'}
          </Empty>
        ) : (
          <ul className="space-y-3">
            {data.customers.map((c) => (
              <li key={c.id}>
                <button type="button" data-customer={c.id} onClick={() => setOpenId(c.id)}
                  className="grid w-full gap-3 rounded-2xl border border-white/8 bg-[#171515] p-4 text-left transition-colors hover:border-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-red xl:grid-cols-[minmax(0,1fr)_minmax(0,34rem)] xl:items-center">
                  <span className="min-w-0">
                    <span className="block break-words font-bold">{c.full_name || 'No name'}</span>
                    <span className="mt-0.5 block break-words text-sm text-zinc-400 [overflow-wrap:anywhere]">{[c.email, c.phone].filter(Boolean).join(' · ')}</span>
                    <span className="mt-2 flex flex-wrap gap-1.5"><CustomerBadges customer={c} /></span>
                  </span>
                  <span className="grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-5">
                    {[
                      ['Orders', c.orders.toLocaleString('en-GB')], ['Spent', pounds(c.spend_pence)],
                      ['Points', c.loyalty_points.toLocaleString('en-GB'), 'text-brand-yellow'], ['Vouchers', c.active_vouchers],
                      ['Last order', c.last_order_at ? ukDay(c.last_order_at) : 'Never'],
                    ].map(([label, value, tone]) => (
                      <span key={label} className="min-w-0">
                        <span className="block text-xs text-zinc-400">{label}</span>
                        <span className={`block text-sm font-semibold tabular-nums ${tone ?? 'text-white'}`}>{value}</span>
                      </span>
                    ))}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {data && data.pages > 1 && (
          <nav aria-label="Pages" className="flex items-center justify-between gap-3">
            <span className="text-xs tabular-nums text-zinc-400">Page {data.page} of {data.pages}</span>
            <span className="flex gap-2">
              <button type="button" aria-label="Previous page" className={quietButton} disabled={page <= 1} onClick={() => setPage(page - 1)}><ChevronLeft className="h-4 w-4" aria-hidden="true" /></button>
              <button type="button" aria-label="Next page" className={quietButton} disabled={page >= data.pages} onClick={() => setPage(page + 1)}><ChevronRight className="h-4 w-4" aria-hidden="true" /></button>
            </span>
          </nav>
        )}
      </div>

      {openId && <CustomerPanel key={openId} id={openId} onClose={closePanel} onChanged={load} />}
    </>
  )
}
