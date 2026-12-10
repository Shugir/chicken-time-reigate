'use client'

import { inputClass } from '@/components/admin/settings/settings-ui'
import { defaultHubPeriod, taxYearLabel, type HubPeriod, type HubPreset } from '@/lib/reports/periods'

export const pillClass = (on: boolean) =>
  `min-h-11 shrink-0 rounded-full border px-4 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-red ${on ? 'bg-brand-red border-brand-red text-white' : 'border-white/10 text-zinc-300 hover:bg-white/5'}`
export const actionClass = 'min-h-11 inline-flex items-center gap-2 rounded-xl border border-white/10 px-4 text-sm font-semibold text-zinc-200 hover:bg-white/5 disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-red'

const PRESETS: { id: HubPreset; label: string }[] = [
  { id: 'day', label: 'Day End' },
  { id: 'daily', label: 'Daily' },
  { id: 'weekly', label: 'Weekly' },
  { id: 'monthly', label: 'Monthly' },
  { id: 'annual', label: 'Annual' },
  { id: 'tax_year', label: 'UK tax year' },
  { id: 'custom', label: 'Custom' },
]

/** Period presets plus the date/year inputs the chosen preset uses. `dayOnly` locks it to one business day. */
export function PeriodControl({ period, onChange, dayOnly = false, valid }: {
  period: HubPeriod; onChange: (patch: Partial<HubPeriod>) => void; dayOnly?: boolean; valid: boolean
}) {
  const preset = dayOnly ? 'day' : period.preset
  const now = defaultHubPeriod(new Date())
  const years = Array.from({ length: 6 }, (_, i) => now.year - i)
  const taxYears = Array.from({ length: 6 }, (_, i) => now.taxYear - i)
  const label = 'block text-sm font-semibold text-zinc-200'
  return (
    <div className="space-y-4">
      {!dayOnly && (
        <div className="flex flex-wrap gap-2" role="group" aria-label="Period">
          {PRESETS.map((p) => (
            <button key={p.id} type="button" aria-pressed={period.preset === p.id} onClick={() => onChange({ preset: p.id })} className={pillClass(period.preset === p.id)}>{p.label}</button>
          ))}
        </div>
      )}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-w-xl">
        {preset === 'day' && (
          <label className={label}>Business day
            <input type="date" value={period.day} onChange={(e) => onChange({ day: e.target.value })} className={`${inputClass} mt-1.5`} />
          </label>
        )}
        {['daily', 'weekly', 'monthly', 'custom'].includes(preset) && (
          <>
            <label className={label}>From
              <input type="date" value={period.from} max={period.to || undefined} onChange={(e) => onChange({ from: e.target.value })} className={`${inputClass} mt-1.5`} />
            </label>
            <label className={label}>To
              <input type="date" value={period.to} min={period.from || undefined} onChange={(e) => onChange({ to: e.target.value })} className={`${inputClass} mt-1.5`} aria-invalid={!valid} />
            </label>
          </>
        )}
        {preset === 'annual' && (
          <label className={label}>Calendar year
            <select value={period.year} onChange={(e) => onChange({ year: Number(e.target.value) })} className={`${inputClass} mt-1.5`}>
              {years.map((y) => <option key={y} value={y}>{y}</option>)}
            </select>
          </label>
        )}
        {preset === 'tax_year' && (
          <label className={label}>Tax year (6 Apr – 5 Apr)
            <select value={period.taxYear} onChange={(e) => onChange({ taxYear: Number(e.target.value) })} className={`${inputClass} mt-1.5`}>
              {taxYears.map((y) => <option key={y} value={y}>{taxYearLabel(y)}</option>)}
            </select>
          </label>
        )}
      </div>
      {!valid && <p role="alert" className="text-sm text-red-400">Pick a start date on or before the end date.</p>}
    </div>
  )
}
