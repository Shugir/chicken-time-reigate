'use client'

import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import toast from 'react-hot-toast'
import { ArrowDown, ArrowUp, Copy, Download, FileText, Loader2, Plus, Save, Sparkles, Trash2, X } from 'lucide-react'
import { PrintPortal, usePrintOnce } from '@/components/admin/receipts/PrintPortal'
import { Switch, inputClass } from '@/components/admin/settings/settings-ui'
import { reportCsv, type ReportMeta, type StoreHeader } from '@/lib/reports/doc'
import { hubPeriodLabel, resolveHubPeriod, type HubPeriod } from '@/lib/reports/periods'
import {
  BLOCK_LABELS, KPI_KEYS, KPI_LABELS, LIMITS, PAPER_WIDTH, SALES_BUCKETS, STARTER_PRESETS, addBlock, availableBlocks, composeReport,
  moveBlock, pageClass, parseConfig, periodFromPick, pickFromPeriod, removeBlock,
  type BlockType, type BuilderBlock, type BuilderConfig, type BuilderParts, type KpiKey,
} from '@/lib/reports/builder'
import { ReportA4 } from './ReportPrint'
import { PeriodControl, actionClass, pillClass } from './PeriodControl'

interface Template { id: string; name: string; description: string | null; config_json: unknown; updated_at: string }
type Data = { key: string; parts: BuilderParts; store: StoreHeader; meta: ReportMeta } | { key: string; error: string }

const card = 'bg-zinc-900 border border-zinc-800 rounded-2xl p-4 sm:p-5 space-y-4'
const heading = 'text-sm font-bold text-white'
const label = 'block text-sm font-semibold text-zinc-200'
const iconBtn = 'min-h-11 min-w-11 inline-flex items-center justify-center rounded-lg border border-white/10 text-zinc-300 hover:bg-white/5 disabled:opacity-30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-red'

const fresh = () => structuredClone(STARTER_PRESETS[1].config)

export function ReportBuilder() {
  const [config, setConfig] = useState<BuilderConfig>(fresh)
  const [period, setPeriod] = useState<HubPeriod>(() => periodFromPick(fresh().period, new Date()))
  const [templates, setTemplates] = useState<Template[] | null>(null)
  const [active, setActive] = useState<{ id: string | null; name: string; description: string }>({ id: null, name: '', description: '' })
  const [data, setData] = useState<Data | null>(null)
  const [view, setView] = useState<'design' | 'preview'>('design')
  const [busy, setBusy] = useState(false)
  const { printing, print } = usePrintOnce()

  const range = resolveHubPeriod(period)
  const valid = !!range.from && !!range.to && range.from <= range.to
  const key = new URLSearchParams({ from: range.from, to: range.to, bucket: range.bucket }).toString()
  const loaded = data && data.key === key && 'parts' in data ? data : null
  const ready = loaded ? { ...loaded, meta: { ...loaded.meta, rangeLabel: hubPeriodLabel(period) } } : null
  const error = data && data.key === key && 'error' in data ? data.error : null
  const report = ready ? composeReport({ ...config, period: pickFromPeriod(period) }, ready.parts, ready.store) : null

  // Data depends only on the period; layout changes recompose locally without a fetch.
  useEffect(() => {
    if (!valid) return
    let live = true
    fetch(`/api/admin/reports/builder?${key}`)
      .then(async (r) => {
        const body = await r.json()
        if (!r.ok) throw new Error(body.error ?? 'Could not load report data')
        return body as { parts: BuilderParts; store: StoreHeader; meta: ReportMeta }
      })
      .then((body) => { if (live) setData({ key, ...body }) })
      .catch((e: Error) => { if (live) setData({ key, error: e.message }) })
    return () => { live = false }
  }, [key, valid])

  useEffect(() => {
    let live = true
    fetch('/api/admin/reports/templates')
      .then(async (r) => (r.ok ? ((await r.json()).templates as Template[]) : []))
      .then((t) => { if (live) setTemplates(t) })
      .catch(() => { if (live) setTemplates([]) })
    return () => { live = false }
  }, [])

  const patch = (p: Partial<BuilderConfig>) => setConfig((c) => ({ ...c, ...p }))
  const setBlocks = (fn: (b: BuilderBlock[]) => BuilderBlock[]) => setConfig((c) => ({ ...c, blocks: fn(c.blocks) }))
  const setBlock = (i: number, b: BuilderBlock) => setBlocks((bs) => bs.map((x, j) => (j === i ? b : x)))

  function load(cfg: BuilderConfig, t: { id: string | null; name: string; description: string }) {
    setConfig(structuredClone(cfg))
    setPeriod(periodFromPick(cfg.period, new Date()))
    setActive(t)
  }

  function openTemplate(id: string) {
    const t = templates?.find((x) => x.id === id)
    if (!t) return
    const parsed = parseConfig(t.config_json)
    if (!parsed.ok) { toast.error(`This template can't be opened: ${parsed.error}`); return }
    load(parsed.value, { id: t.id, name: t.name, description: t.description ?? '' })
  }

  async function save(mode: 'update' | 'new' | 'duplicate') {
    const name = mode === 'duplicate' ? `${active.name || config.title} (copy)`.slice(0, LIMITS.name) : (active.name || config.title).trim()
    const body = JSON.stringify({ name, description: active.description, config: { ...config, period: pickFromPeriod(period) } })
    const url = mode === 'update' && active.id ? `/api/admin/reports/templates/${active.id}` : '/api/admin/reports/templates'
    setBusy(true)
    try {
      const res = await fetch(url, { method: mode === 'update' && active.id ? 'PATCH' : 'POST', headers: { 'Content-Type': 'application/json' }, body })
      const out = await res.json()
      if (!res.ok) throw new Error(out.error ?? 'Could not save the template')
      const t = out.template as Template
      setTemplates((ts) => [t, ...(ts ?? []).filter((x) => x.id !== t.id)])
      setActive({ id: t.id, name: t.name, description: t.description ?? '' })
      toast.success(mode === 'update' ? 'Template updated' : mode === 'duplicate' ? 'Template duplicated' : 'Template saved')
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not save the template')
    } finally {
      setBusy(false)
    }
  }

  async function remove() {
    if (!active.id || !window.confirm(`Delete the template "${active.name}"? This can't be undone.`)) return
    setBusy(true)
    const res = await fetch(`/api/admin/reports/templates/${active.id}`, { method: 'DELETE' }).catch(() => null)
    setBusy(false)
    if (!res?.ok) { toast.error('Could not delete the template'); return }
    setTemplates((ts) => (ts ?? []).filter((x) => x.id !== active.id))
    setActive({ id: null, name: '', description: '' })
    toast.success('Template deleted')
  }

  function exportCsv() {
    if (!report || !ready) return
    const blob = new Blob([reportCsv(report.doc, report.store, ready.meta)], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `${config.title.replace(/[^\w-]+/g, '_').slice(0, 60) || 'report'}_${range.from}_to_${range.to}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  const canSave = config.title.trim().length > 0 && config.blocks.length > 0 && valid && !busy

  const design = (
    <div className="space-y-5">
      <section className={card} aria-labelledby="b-templates">
        <h2 id="b-templates" className={heading}>Templates</h2>
        <div>
          <p className="text-xs font-semibold text-zinc-400 mb-2">Start from a preset</p>
          <div className="grid gap-2">
            {STARTER_PRESETS.map((p) => (
              <button key={p.id} type="button" onClick={() => load(p.config, { id: null, name: p.name, description: p.description })}
                className="min-h-11 text-left rounded-xl border border-white/10 px-3 py-2 hover:bg-white/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-red">
                <span className="flex items-center gap-2 text-sm font-semibold text-white"><Sparkles className="w-4 h-4 text-brand-red shrink-0" aria-hidden="true" />{p.name}</span>
                <span className="block text-xs text-zinc-400 mt-0.5">{p.description}</span>
              </button>
            ))}
          </div>
        </div>
        <label className={label}>Saved templates
          <select value={active.id ?? ''} onChange={(e) => openTemplate(e.target.value)} className={`${inputClass} mt-1.5`} disabled={!templates?.length}>
            <option value="">{templates === null ? 'Loading…' : templates.length ? 'Open a saved template…' : 'No saved templates yet'}</option>
            {templates?.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        </label>
        <label className={label}>Template name
          <input value={active.name} maxLength={LIMITS.name} onChange={(e) => setActive((a) => ({ ...a, name: e.target.value }))} placeholder="e.g. Monthly Accountant Pack" className={`${inputClass} mt-1.5`} />
        </label>
        <label className={label}>Description <span className="font-normal text-zinc-500">(optional)</span>
          <input value={active.description} maxLength={LIMITS.description} onChange={(e) => setActive((a) => ({ ...a, description: e.target.value }))} className={`${inputClass} mt-1.5`} />
        </label>
        <div className="flex flex-wrap gap-2">
          {active.id ? (
            <>
              <button type="button" onClick={() => save('update')} disabled={!canSave} className={actionClass}><Save className="w-4 h-4" aria-hidden="true" />Update template</button>
              <button type="button" onClick={() => save('duplicate')} disabled={!canSave} className={actionClass}><Copy className="w-4 h-4" aria-hidden="true" />Duplicate</button>
              <button type="button" onClick={remove} disabled={busy} className={`${actionClass} text-red-300`}><Trash2 className="w-4 h-4" aria-hidden="true" />Delete</button>
            </>
          ) : (
            <button type="button" onClick={() => save('new')} disabled={!canSave} className={actionClass}><Save className="w-4 h-4" aria-hidden="true" />Save template</button>
          )}
        </div>
      </section>

      <section className={card} aria-labelledby="b-header">
        <h2 id="b-header" className={heading}>Header & layout</h2>
        <label className={label}>Report title
          <input value={config.title} maxLength={LIMITS.title} onChange={(e) => patch({ title: e.target.value })} className={`${inputClass} mt-1.5`} aria-invalid={!config.title.trim()} />
        </label>
        <label className={label}>Subtitle <span className="font-normal text-zinc-500">(optional)</span>
          <input value={config.subtitle} maxLength={LIMITS.subtitle} onChange={(e) => patch({ subtitle: e.target.value })} className={`${inputClass} mt-1.5`} />
        </label>
        <div className="divide-y divide-zinc-800">
          {([['showStore', 'Store address & phone'], ['showVatNumber', 'VAT registration number']] as const).map(([k, l]) => (
            <div key={k} className="flex items-center justify-between gap-3 py-1">
              <span id={`b-${k}`} className="text-sm text-zinc-200">{l}</span>
              <Switch checked={config[k]} onChange={() => patch({ [k]: !config[k] })} labelledBy={`b-${k}`} />
            </div>
          ))}
        </div>
        <Choice legend="Orientation" value={config.orientation} onChange={(v) => patch({ orientation: v })}
          options={[['portrait', 'A4 portrait'], ['landscape', 'A4 landscape']]} />
        <Choice legend="Density" value={config.density} onChange={(v) => patch({ density: v })}
          options={[['executive', 'Executive summary'], ['detailed', 'Detailed breakdown']]} />
      </section>

      <section className={card} aria-labelledby="b-period">
        <h2 id="b-period" className={heading}>Period</h2>
        <PeriodControl period={period} onChange={(p) => setPeriod((x) => ({ ...x, ...p }))} valid={valid} loading={valid && !ready && !error} />
        <p className="text-xs text-zinc-500">Saved templates remember the preset: Daily, Weekly and Monthly reopen on the current day, week or month.</p>
      </section>

      <section className={card} aria-labelledby="b-blocks">
        <h2 id="b-blocks" className={heading}>Blocks</h2>
        {config.blocks.length === 0 && <p className="text-sm text-zinc-400">Add at least one block.</p>}
        <ol className="space-y-2">
          {config.blocks.map((b, i) => (
            <li key={b.type} className="rounded-xl border border-white/10 p-3 space-y-3">
              <div className="flex items-center gap-2">
                <span className="min-w-0 flex-1 text-sm font-semibold text-white">{i + 1}. {BLOCK_LABELS[b.type]}</span>
                <button type="button" onClick={() => setBlocks((bs) => moveBlock(bs, i, -1))} disabled={i === 0} className={iconBtn} aria-label={`Move ${BLOCK_LABELS[b.type]} up`}><ArrowUp className="w-4 h-4" aria-hidden="true" /></button>
                <button type="button" onClick={() => setBlocks((bs) => moveBlock(bs, i, 1))} disabled={i === config.blocks.length - 1} className={iconBtn} aria-label={`Move ${BLOCK_LABELS[b.type]} down`}><ArrowDown className="w-4 h-4" aria-hidden="true" /></button>
                <button type="button" onClick={() => setBlocks((bs) => removeBlock(bs, i))} className={iconBtn} aria-label={`Remove ${BLOCK_LABELS[b.type]}`}><X className="w-4 h-4" aria-hidden="true" /></button>
              </div>
              {b.type === 'kpis' && <KpiPicker value={b.kpis ?? []} onChange={(kpis) => setBlock(i, { ...b, kpis })} />}
              {b.type === 'sales' && (
                <Choice legend="Break down by" value={b.bucket ?? 'day'} onChange={(bucket) => setBlock(i, { ...b, bucket })}
                  options={SALES_BUCKETS.map((x) => [x, x[0].toUpperCase() + x.slice(1)] as [typeof x, string])} />
              )}
              {b.type === 'signoff' && (
                <label className={label}>Notes for the accountant / manager
                  <textarea value={config.footerNote} maxLength={LIMITS.footerNote} rows={3} onChange={(e) => patch({ footerNote: e.target.value })} className={`${inputClass} mt-1.5`} />
                </label>
              )}
            </li>
          ))}
        </ol>
        {availableBlocks(config.blocks).length > 0 && (
          <label className={label}>Add a block
            <span className="mt-1.5 flex gap-2">
              <select id="b-add" defaultValue="" onChange={(e) => { if (e.target.value) { setBlocks((bs) => addBlock(bs, e.target.value as BlockType)); e.target.value = '' } }} className={inputClass}>
                <option value="">Choose a block…</option>
                {availableBlocks(config.blocks).map((t) => <option key={t} value={t}>{BLOCK_LABELS[t]}</option>)}
              </select>
              <Plus className="w-5 h-5 self-center text-zinc-500 shrink-0" aria-hidden="true" />
            </span>
          </label>
        )}
      </section>
    </div>
  )

  const preview = (
    <div className="space-y-3">
      {error ? (
        <div role="alert" className="bg-zinc-900 border border-red-500/40 rounded-2xl p-5 text-sm text-red-300">{error}</div>
      ) : !report || !ready ? (
        <div className="flex justify-center py-16"><Loader2 className="w-6 h-6 animate-spin text-zinc-500" aria-label="Loading report data" /></div>
      ) : config.blocks.length === 0 ? (
        <p className="text-sm text-zinc-400">Add a block to see the report.</p>
      ) : (
        <Paper width={PAPER_WIDTH[config.orientation]}>
          <ReportA4 doc={report.doc} store={report.store} meta={ready.meta} sheetClass={pageClass(config.orientation)} preview />
        </Paper>
      )}
    </div>
  )

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={print} disabled={!report || printing || !config.blocks.length} className={actionClass}><FileText className="w-4 h-4" aria-hidden="true" />Print A4 / Save PDF</button>
        <button type="button" onClick={exportCsv} disabled={!report || !config.blocks.length} className={actionClass}><Download className="w-4 h-4" aria-hidden="true" />Export combined CSV</button>
      </div>

      <div className="flex gap-2 lg:hidden" role="tablist" aria-label="Builder view">
        {(['design', 'preview'] as const).map((v) => (
          <button key={v} type="button" role="tab" aria-selected={view === v} onClick={() => setView(v)} className={pillClass(view === v)}>{v === 'design' ? 'Design' : 'Preview'}</button>
        ))}
      </div>

      <div className="lg:grid lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)] lg:gap-6 lg:items-start">
        <div className={view === 'design' ? '' : 'hidden lg:block'}>{design}</div>
        <div className={`${view === 'preview' ? '' : 'hidden lg:block'} lg:sticky lg:top-4 lg:max-h-[calc(100dvh-2rem)] lg:overflow-y-auto lg:rounded-lg`}>{preview}</div>
      </div>

      {report && ready && config.blocks.length > 0 && (
        <PrintPortal>
          <ReportA4 doc={report.doc} store={report.store} meta={ready.meta} sheetClass={pageClass(config.orientation)} />
        </PrintPortal>
      )}
    </div>
  )
}

function Choice<T extends string>({ legend, value, onChange, options }: { legend: string; value: T; onChange: (v: T) => void; options: [T, string][] }) {
  return (
    <fieldset>
      <legend className="text-sm font-semibold text-zinc-200 mb-2">{legend}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map(([v, l]) => (
          <button key={v} type="button" aria-pressed={value === v} onClick={() => onChange(v)} className={pillClass(value === v)}>{l}</button>
        ))}
      </div>
    </fieldset>
  )
}

function KpiPicker({ value, onChange }: { value: KpiKey[]; onChange: (v: KpiKey[]) => void }) {
  // Keeps the canonical order so the strip reads the same however the boxes were ticked.
  const toggle = (k: KpiKey) => onChange(value.includes(k) ? value.filter((x) => x !== k) : KPI_KEYS.filter((x) => x === k || value.includes(x)))
  return (
    <fieldset>
      <legend className="text-xs font-semibold text-zinc-400 mb-1">KPIs to show</legend>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-3">
        {KPI_KEYS.map((k) => (
          <label key={k} className="flex min-h-11 items-center gap-2 text-sm text-zinc-200">
            <input type="checkbox" checked={value.includes(k)} onChange={() => toggle(k)} disabled={value.length === 1 && value.includes(k)} className="h-4 w-4 accent-[#E4002B]" />
            {KPI_LABELS[k]}
          </label>
        ))}
      </div>
    </fieldset>
  )
}

/** The A4 sheet at true size, zoomed down to fit its column (so the preview is the printout). */
function Paper({ width, children }: { width: string; children: React.ReactNode }) {
  const outer = useRef<HTMLDivElement>(null)
  const [zoom, setZoom] = useState(1)
  const px = (parseFloat(width) * 96) / 25.4 // mm → CSS px
  useLayoutEffect(() => {
    const el = outer.current
    if (!el) return
    const fit = () => setZoom(Math.min(1, el.clientWidth / px))
    fit()
    const ro = new ResizeObserver(fit)
    ro.observe(el)
    return () => ro.disconnect()
  }, [px])
  return (
    <div ref={outer} className="w-full overflow-hidden rounded-lg">
      <div style={{ width, zoom }}>{children}</div>
    </div>
  )
}
