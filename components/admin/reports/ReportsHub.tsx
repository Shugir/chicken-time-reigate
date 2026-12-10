'use client'

import { useEffect, useState } from 'react'
import toast from 'react-hot-toast'
import { AlertTriangle, Download, FileText, Loader2, ReceiptText, RefreshCw, Router } from 'lucide-react'
import { PrintPortal, usePrintOnce } from '@/components/admin/receipts/PrintPortal'
import { inputClass } from '@/components/admin/settings/settings-ui'
import { formatCell, reportCsv, type ReportDoc, type ReportId, type ReportMeta, type StoreHeader } from '@/lib/reports/doc'
import {
  defaultHubPeriod, resolveHubPeriod, taxYearLabel, type HubPeriod, type HubPreset,
} from '@/lib/reports/periods'
import { ReportA4, ReportThermal } from './ReportPrint'

const TABS: { id: ReportId; label: string }[] = [
  { id: 'day_end', label: 'Day End' },
  { id: 'sales', label: 'Sales & VAT' },
  { id: 'pnl', label: 'Profit & Loss' },
  { id: 'refunds', label: 'Refunds' },
  { id: 'stripe', label: 'Stripe' },
  { id: 'deals', label: 'Offers & Deals' },
  { id: 'drivers', label: 'Drivers' },
]
const PRESETS: { id: HubPreset; label: string }[] = [
  { id: 'day', label: 'Day End' },
  { id: 'daily', label: 'Daily' },
  { id: 'weekly', label: 'Weekly' },
  { id: 'monthly', label: 'Monthly' },
  { id: 'annual', label: 'Annual' },
  { id: 'tax_year', label: 'UK tax year' },
  { id: 'custom', label: 'Custom' },
]

type Loaded = { key: string; doc: ReportDoc; store: StoreHeader; meta: ReportMeta } | { key: string; error: string }

const pill = (on: boolean) =>
  `min-h-11 shrink-0 rounded-full border px-4 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-red ${on ? 'bg-brand-red border-brand-red text-white' : 'border-white/10 text-zinc-300 hover:bg-white/5'}`
const action = 'min-h-11 inline-flex items-center gap-2 rounded-xl border border-white/10 px-4 text-sm font-semibold text-zinc-200 hover:bg-white/5 disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-red'

export function ReportsHub() {
  const [tab, setTab] = useState<ReportId>('day_end')
  const [period, setPeriod] = useState<HubPeriod>(() => ({ ...defaultHubPeriod(new Date()), preset: 'day' }))
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const [reloads, setReloads] = useState(0)
  const [format, setFormat] = useState<'a4' | 'thermal'>('a4')
  const [syncing, setSyncing] = useState(false)
  const { printing, print } = usePrintOnce()

  // Day End is one business day; every other report can use any period.
  const effective: HubPeriod = tab === 'day_end' ? { ...period, preset: 'day' } : period
  const range = resolveHubPeriod(effective)
  const valid = !!range.from && !!range.to && range.from <= range.to
  const query = new URLSearchParams({ report: tab, from: range.from, to: range.to, bucket: range.bucket }).toString()
  const key = `${query}|${reloads}`
  const loading = valid && loaded?.key !== key
  const ready = loaded && loaded.key === key && 'doc' in loaded ? loaded : null
  const error = loaded && loaded.key === key && 'error' in loaded ? loaded.error : null

  // State only changes from the fetch callbacks; a stale response is dropped.
  useEffect(() => {
    if (!valid) return
    let active = true
    fetch(`/api/admin/reports?${query}`)
      .then(async (r) => {
        const body = await r.json()
        if (!r.ok) throw new Error(body.error ?? 'Could not load the report')
        return body as { doc: ReportDoc; store: StoreHeader; meta: ReportMeta }
      })
      .then((body) => { if (active) setLoaded({ key, ...body }) })
      .catch((e: Error) => { if (active) setLoaded({ key, error: e.message }) })
    return () => { active = false }
  }, [key]) // eslint-disable-line react-hooks/exhaustive-deps

  const set = (patch: Partial<HubPeriod>) => setPeriod((p) => ({ ...p, ...patch }))
  const printAs = (f: 'a4' | 'thermal') => { setFormat(f); print() }

  function exportCsv() {
    if (!ready) return
    const blob = new Blob([reportCsv(ready.doc, ready.store, ready.meta)], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `${tab}_${range.from}_to_${range.to}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  async function sendToPrinter() {
    const t = toast.loading('Sending to thermal printer…')
    const res = await fetch('/api/admin/reports/print', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ report: tab, from: range.from, to: range.to, bucket: range.bucket }),
    }).catch(() => null)
    const body = res ? await res.json().catch(() => ({})) : {}
    if (res?.ok) toast.success('Sent to printer', { id: t })
    else toast.error(body.error ?? 'Could not reach the printer', { id: t })
  }

  async function syncFees() {
    setSyncing(true)
    let synced = 0
    try {
      // The endpoint works in batches; keep going while it makes progress.
      for (let i = 0; i < 40; i++) {
        const res = await fetch('/api/admin/reports/sync-stripe-fees', {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ from: range.from, to: range.to }),
        })
        const body = await res.json()
        if (!res.ok) throw new Error(body.error ?? 'Sync failed')
        synced += body.synced
        if (!body.remaining || body.synced === 0) {
          if (body.failed?.length) toast.error(`${body.failed.length} order(s) could not be read from Stripe`)
          break
        }
      }
      toast.success(`Synced ${synced} Stripe fee${synced === 1 ? '' : 's'}`)
      setReloads((n) => n + 1)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Sync failed')
    } finally {
      setSyncing(false)
    }
  }

  const years = Array.from({ length: 6 }, (_, i) => defaultHubPeriod(new Date()).year - i)
  const taxYears = Array.from({ length: 6 }, (_, i) => defaultHubPeriod(new Date()).taxYear - i)

  return (
    <div className="space-y-5">
      <div className="flex gap-2 overflow-x-auto sm:flex-wrap sm:overflow-visible pb-1 -mx-1 px-1" role="tablist" aria-label="Reports">
        {TABS.map((t) => (
          <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)} className={pill(tab === t.id)}>{t.label}</button>
        ))}
      </div>

      <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-4 sm:p-5 space-y-4">
        {tab !== 'day_end' && (
          <div className="flex flex-wrap gap-2" role="group" aria-label="Period">
            {PRESETS.map((p) => (
              <button key={p.id} type="button" aria-pressed={period.preset === p.id} onClick={() => set({ preset: p.id })} className={pill(period.preset === p.id)}>{p.label}</button>
            ))}
          </div>
        )}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-w-xl">
          {effective.preset === 'day' && (
            <label className="block text-sm font-semibold text-zinc-200">Business day
              <input type="date" value={period.day} onChange={(e) => set({ day: e.target.value })} className={`${inputClass} mt-1.5`} />
            </label>
          )}
          {['daily', 'weekly', 'monthly', 'custom'].includes(effective.preset) && (
            <>
              <label className="block text-sm font-semibold text-zinc-200">From
                <input type="date" value={period.from} max={period.to || undefined} onChange={(e) => set({ from: e.target.value })} className={`${inputClass} mt-1.5`} />
              </label>
              <label className="block text-sm font-semibold text-zinc-200">To
                <input type="date" value={period.to} min={period.from || undefined} onChange={(e) => set({ to: e.target.value })} className={`${inputClass} mt-1.5`} aria-invalid={!valid} />
              </label>
            </>
          )}
          {effective.preset === 'annual' && (
            <label className="block text-sm font-semibold text-zinc-200">Calendar year
              <select value={period.year} onChange={(e) => set({ year: Number(e.target.value) })} className={`${inputClass} mt-1.5`}>
                {years.map((y) => <option key={y} value={y}>{y}</option>)}
              </select>
            </label>
          )}
          {effective.preset === 'tax_year' && (
            <label className="block text-sm font-semibold text-zinc-200">Tax year (6 Apr – 5 Apr)
              <select value={period.taxYear} onChange={(e) => set({ taxYear: Number(e.target.value) })} className={`${inputClass} mt-1.5`}>
                {taxYears.map((y) => <option key={y} value={y}>{taxYearLabel(y)}</option>)}
              </select>
            </label>
          )}
        </div>
        {!valid && <p role="alert" className="text-sm text-red-400">Pick a start date on or before the end date.</p>}
      </div>

      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => printAs('a4')} disabled={!ready || printing} className={action}><FileText className="w-4 h-4" aria-hidden="true" />Print A4 / Save PDF</button>
        <button type="button" onClick={() => printAs('thermal')} disabled={!ready || printing} className={action}><ReceiptText className="w-4 h-4" aria-hidden="true" />Print 80mm</button>
        <button type="button" onClick={sendToPrinter} disabled={!ready} className={action}><Router className="w-4 h-4" aria-hidden="true" />Network printer</button>
        <button type="button" onClick={exportCsv} disabled={!ready} className={action}><Download className="w-4 h-4" aria-hidden="true" />Export CSV</button>
      </div>

      {ready && (ready.doc.missingFees ?? 0) > 0 && (
        <div role="status" className="flex flex-wrap items-center gap-3 rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4 text-sm text-amber-200">
          <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span className="min-w-0 flex-1">{ready.doc.missingFees} paid order{ready.doc.missingFees === 1 ? ' has' : 's have'} no Stripe fee synced yet.</span>
          <button type="button" onClick={syncFees} disabled={syncing} className="min-h-11 inline-flex items-center gap-2 rounded-xl bg-amber-400 px-4 font-bold text-zinc-950 hover:bg-amber-300 disabled:opacity-50">
            {syncing ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <RefreshCw className="w-4 h-4" aria-hidden="true" />}Sync missing Stripe fees
          </button>
        </div>
      )}

      {error ? (
        <div role="alert" className="bg-zinc-900 border border-red-500/40 rounded-2xl p-5 text-sm text-red-300 flex flex-wrap items-center gap-3">
          {error}
          <button type="button" onClick={() => setReloads((n) => n + 1)} className="min-h-11 rounded-lg border border-white/10 px-3 text-zinc-200 hover:bg-white/5">Try again</button>
        </div>
      ) : loading || !ready ? (
        <div className="flex justify-center py-16"><Loader2 className="w-6 h-6 animate-spin text-zinc-500" aria-label="Loading report" /></div>
      ) : (
        <ReportScreen doc={ready.doc} meta={ready.meta} />
      )}

      {ready && (
        <PrintPortal>
          {format === 'a4' ? <ReportA4 doc={ready.doc} store={ready.store} meta={ready.meta} /> : <ReportThermal doc={ready.doc} store={ready.store} meta={ready.meta} />}
        </PrintPortal>
      )}
    </div>
  )
}

function ReportScreen({ doc, meta }: { doc: ReportDoc; meta: ReportMeta }) {
  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-lg font-bold text-white">{doc.title}</h2>
        <p className="text-sm text-zinc-400 tabular-nums">{meta.rangeLabel} · generated {meta.generatedAt}</p>
      </div>
      <dl className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-3">
        {doc.kpis.map((k) => (
          <div key={k.label} className={`rounded-2xl border p-4 min-w-0 ${k.strong ? 'border-brand-red/50 bg-brand-red/10' : 'border-zinc-800 bg-zinc-900'}`}>
            <dt className="text-xs font-semibold text-zinc-400">{k.label}</dt>
            <dd className="mt-1 text-lg sm:text-xl font-black text-white tabular-nums truncate">{formatCell(k.value, k.kind)}</dd>
          </div>
        ))}
      </dl>
      {doc.sections.map((s) => (
        <section key={s.id} className="bg-zinc-900 border border-zinc-800 rounded-2xl" aria-labelledby={`sec-${s.id}`}>
          <h3 id={`sec-${s.id}`} className="px-4 sm:px-5 pt-4 text-sm font-bold text-white">{s.title}</h3>
          {s.rows.length === 0 && !s.total ? <p className="px-4 sm:px-5 py-4 text-sm text-zinc-400">{s.empty ?? 'Nothing to show.'}</p> : (
            <div className="overflow-x-auto p-2 sm:p-3">
              <table className="w-full text-sm">
                <thead>
                  <tr>{s.columns.map((c) => <th key={c.key} scope="col" className={`px-2 py-2 text-xs font-semibold text-zinc-400 whitespace-nowrap ${c.kind === 'text' ? 'text-left' : 'text-right'}`}>{c.label}</th>)}</tr>
                </thead>
                <tbody className="divide-y divide-zinc-800">
                  {s.rows.map((r, i) => (
                    <tr key={i}>{s.columns.map((c, ci) => <td key={c.key} className={`px-2 py-2 ${ci === 0 ? 'whitespace-nowrap ' : ''}${c.kind === 'text' ? 'text-left text-zinc-200' : 'text-right tabular-nums text-white whitespace-nowrap'}`}>{formatCell(r[c.key] ?? null, c.kind)}</td>)}</tr>
                  ))}
                  {s.total && (
                    <tr className="font-bold border-t-2 border-zinc-700">{s.columns.map((c) => <td key={c.key} className={`px-2 py-2 text-white ${c.kind === 'text' ? 'text-left' : 'text-right tabular-nums whitespace-nowrap'}`}>{s.total![c.key] === undefined ? '' : formatCell(s.total![c.key], c.kind)}</td>)}</tr>
                  )}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ))}
      {doc.notes.length > 0 && <ul className="list-disc pl-5 space-y-1 text-xs text-zinc-400">{doc.notes.map((n) => <li key={n}>{n}</li>)}</ul>}
    </div>
  )
}
