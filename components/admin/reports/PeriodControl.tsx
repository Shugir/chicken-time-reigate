'use client'

import { inputClass } from '@/components/admin/settings/settings-ui'
import { CalendarRange, ChevronLeft, ChevronRight, Loader2 } from 'lucide-react'
import {
  HUB_PRESET_LABELS, canShiftForward, customShortcut, defaultHubPeriod, hubPeriodLabel, shiftHubPeriod, taxYearLabel,
  type CustomShortcut, type HubPeriod, type HubPreset,
} from '@/lib/reports/periods'

export const pillClass = (on: boolean) =>
  `min-h-11 shrink-0 rounded-full border px-4 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-red ${on ? 'bg-brand-red border-brand-red text-white' : 'border-white/10 text-zinc-300 hover:bg-white/5'}`
export const actionClass = 'min-h-11 inline-flex items-center gap-2 rounded-xl border border-white/10 px-4 text-sm font-semibold text-zinc-200 hover:bg-white/5 disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-red'

const PRESETS: HubPreset[] = ['day', 'daily', 'weekly', 'monthly', 'annual', 'tax_year', 'custom']
const STEP: Record<HubPreset, string> = { day: 'day', daily: 'day', weekly: 'week', monthly: 'month', annual: 'year', tax_year: 'tax year', custom: 'range' }
const SHORTCUTS: { id: CustomShortcut; label: string }[] = [
  { id: 'yesterday', label: 'Yesterday' }, { id: 'last7', label: 'Last 7 days' }, { id: 'last30', label: 'Last 30 days' }, { id: 'last_month', label: 'Last month' },
]
const stepClass = 'min-h-11 inline-flex items-center gap-1 rounded-xl border border-white/10 px-3 text-sm font-semibold text-zinc-200 hover:bg-white/5 disabled:opacity-30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-red'

/**
 * Period presets, the input for the chosen one, Prev/Next, and the window being shown.
 * `dayOnly` locks it to one business day (Day End). `loading` marks the label while data refreshes.
 */
export function PeriodControl({ period, onChange, dayOnly = false, valid, loading = false }: {
  period: HubPeriod; onChange: (patch: Partial<HubPeriod>) => void; dayOnly?: boolean; valid: boolean; loading?: boolean
}) {
  const p: HubPeriod = dayOnly ? { ...period, preset: 'day' } : period
  const today = new Date()
  const now = defaultHubPeriod(today)
  const years = Array.from({ length: 6 }, (_, i) => now.year - i)
  const taxYears = Array.from({ length: 6 }, (_, i) => now.taxYear - i)
  const label = 'block text-sm font-semibold text-zinc-200'
  const step = STEP[p.preset]
  return (
    <div className="space-y-4">
      {!dayOnly && (
        <div className="flex flex-wrap gap-2" role="group" aria-label="Period">
          {PRESETS.map((id) => (
            <button key={id} type="button" aria-pressed={period.preset === id} onClick={() => onChange({ preset: id })} className={pillClass(period.preset === id)}>{HUB_PRESET_LABELS[id]}</button>
          ))}
        </div>
      )}
      <div className="flex flex-wrap items-end gap-2">
        {p.preset !== 'custom' && (
          <button type="button" onClick={() => onChange(shiftHubPeriod(p, -1))} disabled={!valid} className={stepClass} aria-label={`Previous ${step}`}>
            <ChevronLeft className="w-4 h-4" aria-hidden="true" />Prev{step === 'day' ? '' : ` ${step}`}
          </button>
        )}
        {(p.preset === 'day' || p.preset === 'daily') && (
          <label className={label}>Business day
            <input type="date" value={p.day} max={now.day} onChange={(e) => onChange({ day: e.target.value })} className={`${inputClass} mt-1.5`} />
          </label>
        )}
        {p.preset === 'weekly' && (
          <label className={label}>Week containing
            <input type="date" value={p.day} max={now.day} onChange={(e) => onChange({ day: e.target.value })} className={`${inputClass} mt-1.5`} />
          </label>
        )}
        {p.preset === 'monthly' && (
          <label className={label}>Month
            <input type="month" value={p.day.slice(0, 7)} max={now.day.slice(0, 7)} onChange={(e) => e.target.value && onChange({ day: `${e.target.value}-01` })} className={`${inputClass} mt-1.5`} />
          </label>
        )}
        {p.preset === 'annual' && (
          <label className={label}>Calendar year
            <select value={p.year} onChange={(e) => onChange({ year: Number(e.target.value) })} className={`${inputClass} mt-1.5`}>
              {years.map((y) => <option key={y} value={y}>{y}</option>)}
            </select>
          </label>
        )}
        {p.preset === 'tax_year' && (
          <label className={label}>Tax year (6 Apr – 5 Apr)
            <select value={p.taxYear} onChange={(e) => onChange({ taxYear: Number(e.target.value) })} className={`${inputClass} mt-1.5`}>
              {taxYears.map((y) => <option key={y} value={y}>{taxYearLabel(y)}</option>)}
            </select>
          </label>
        )}
        {p.preset === 'custom' && (
          <>
            <label className={label}>From
              <input type="date" value={p.from} max={p.to || undefined} onChange={(e) => onChange({ from: e.target.value })} className={`${inputClass} mt-1.5`} />
            </label>
            <label className={label}>To
              <input type="date" value={p.to} min={p.from || undefined} onChange={(e) => onChange({ to: e.target.value })} className={`${inputClass} mt-1.5`} aria-invalid={!valid} />
            </label>
          </>
        )}
        {p.preset !== 'custom' && (
          <button type="button" onClick={() => onChange(shiftHubPeriod(p, 1))} disabled={!valid || !canShiftForward(p, today)} className={stepClass} aria-label={`Next ${step}`}>
            Next{step === 'day' ? '' : ` ${step}`}<ChevronRight className="w-4 h-4" aria-hidden="true" />
          </button>
        )}
      </div>
      {p.preset === 'custom' && (
        <div className="flex flex-wrap gap-2" role="group" aria-label="Quick ranges">
          {SHORTCUTS.map((s) => (
            <button key={s.id} type="button" onClick={() => onChange(customShortcut(s.id, today))} className={stepClass}>{s.label}</button>
          ))}
        </div>
      )}
      {!valid && <p role="alert" className="text-sm text-red-400">Pick a start date on or before the end date.</p>}
      {valid && (
        <p role="status" aria-live="polite" className="inline-flex flex-wrap items-center gap-2 rounded-full border border-white/12 bg-white/5 px-3 py-1.5 text-sm text-zinc-100 tabular-nums">
          <CalendarRange className="w-4 h-4 text-zinc-400 shrink-0" aria-hidden="true" />
          <span><span className="text-zinc-400">Showing:</span> {hubPeriodLabel(p)}</span>
          {loading && <Loader2 className="w-3.5 h-3.5 animate-spin text-zinc-400" aria-label="Updating" />}
        </p>
      )}
    </div>
  )
}
