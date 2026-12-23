'use client'

import type { ReactNode } from 'react'
import { Check, Loader2, RotateCcw, type LucideIcon } from 'lucide-react'

/** Shared building blocks for the Store Settings page. */

export const inputClass =
  'w-full min-h-11 bg-zinc-800 border border-zinc-700 rounded-lg px-3.5 py-2.5 text-sm text-white placeholder:text-zinc-500 [color-scheme:dark] focus:outline-none focus:ring-2 focus:ring-brand-red focus:border-transparent aria-[invalid=true]:border-red-500'

export function Section({ id, icon: Icon, title, description, action, children }: {
  id: string
  icon: LucideIcon
  title: string
  description: string
  action?: ReactNode
  children: ReactNode
}) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="scroll-mt-32 lg:scroll-mt-20 bg-zinc-900 border border-zinc-800 rounded-2xl">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between px-4 py-4 sm:px-6 sm:py-5 border-b border-zinc-800">
        <div className="flex items-start gap-3 min-w-0">
          <span className="w-10 h-10 rounded-xl bg-zinc-800 flex items-center justify-center shrink-0">
            <Icon className="w-5 h-5 text-zinc-300" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <h2 id={`${id}-title`} className="text-base font-bold text-white">{title}</h2>
            <p className="text-sm text-zinc-400 mt-0.5">{description}</p>
          </div>
        </div>
        {action && <div className="shrink-0">{action}</div>}
      </header>
      <div className="px-4 py-5 sm:px-6 space-y-5">{children}</div>
    </section>
  )
}

export function Field({ id, label, hint, error, counter, children }: {
  id: string
  label: string
  hint?: string
  error?: string
  counter?: ReactNode
  children: ReactNode
}) {
  return (
    <div className="min-w-0">
      <div className="flex items-baseline justify-between gap-3 mb-1.5">
        <label htmlFor={id} className="text-sm font-semibold text-zinc-200">{label}</label>
        {counter}
      </div>
      {children}
      {error
        ? <p id={`${id}-error`} role="alert" className="mt-1.5 text-xs font-medium text-red-400">{error}</p>
        : hint && <p id={`${id}-hint`} className="mt-1.5 text-xs text-zinc-500">{hint}</p>}
    </div>
  )
}

export type Tone = 'good' | 'bad' | 'warn' | 'neutral'

const TONES: Record<Tone, string> = {
  good:    'bg-emerald-500/15 text-emerald-300 ring-emerald-500/30',
  bad:     'bg-red-500/15 text-red-300 ring-red-500/40',
  warn:    'bg-amber-500/15 text-amber-300 ring-amber-500/30',
  neutral: 'bg-zinc-800 text-zinc-300 ring-zinc-700',
}
const DOTS: Record<Tone, string> = {
  good: 'bg-emerald-400', bad: 'bg-red-400', warn: 'bg-amber-400', neutral: 'bg-zinc-500',
}

export function StatusBadge({ tone, children }: { tone: Tone; children: ReactNode }) {
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-bold uppercase tracking-wide ring-1 ring-inset whitespace-nowrap ${TONES[tone]}`}>
      <span className={`w-1.5 h-1.5 rounded-full ${DOTS[tone]}`} aria-hidden="true" />
      {children}
    </span>
  )
}

/** A switch with a 44px touch target around a compact track. */
export function Switch({ checked, onChange, disabled, label, labelledBy, onTone = 'bg-emerald-500', offTone = 'bg-zinc-700' }: {
  checked: boolean
  onChange: () => void
  disabled?: boolean
  label?: string
  labelledBy?: string
  onTone?: string
  offTone?: string
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      aria-labelledby={labelledBy}
      onClick={onChange}
      disabled={disabled}
      className="group inline-flex min-h-11 min-w-11 items-center justify-center shrink-0 rounded-full focus:outline-none disabled:opacity-50 disabled:cursor-wait"
    >
      <span className={`relative inline-flex h-7 w-12 items-center rounded-full transition-colors duration-200 group-focus-visible:ring-2 group-focus-visible:ring-brand-red group-focus-visible:ring-offset-2 group-focus-visible:ring-offset-zinc-900 ${checked ? onTone : offTone}`}>
        <span className={`inline-block h-5 w-5 rounded-full bg-white shadow transition-transform duration-200 ${checked ? 'translate-x-6' : 'translate-x-1'}`} />
      </span>
    </button>
  )
}

/** One high-impact switch row: title, live status badge, explanation. */
export function ControlRow({ id, title, badge, description, children, alert }: {
  id: string
  title: string
  badge: ReactNode
  description: string
  children: ReactNode
  alert?: boolean
}) {
  return (
    <div className={`rounded-xl border p-4 transition-colors ${alert ? 'bg-red-950/30 border-red-800/60' : 'bg-zinc-950/40 border-zinc-800'}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <p id={id} className="text-sm font-bold text-white">{title}</p>
            {badge}
          </div>
          <p className="text-sm text-zinc-400 mt-1.5 leading-snug">{description}</p>
        </div>
        {children}
      </div>
    </div>
  )
}

/** Pick one of a few modes. Real radio buttons, so arrow keys and screen readers work. */
export function ModePicker<T extends string>({ name, labelledBy, options, value, onChange, disabled }: {
  name: string
  labelledBy: string
  options: readonly { value: T; label: string; description: string }[]
  value: T
  onChange: (value: T) => void
  disabled?: boolean
}) {
  return (
    <div role="radiogroup" aria-labelledby={labelledBy} className="mt-4 grid gap-2 sm:grid-cols-2">
      {options.map((o) => (
        <label
          key={o.value}
          className={`flex min-h-11 cursor-pointer items-start gap-3 rounded-lg border p-3 transition-colors focus-within:ring-2 focus-within:ring-brand-red has-[:disabled]:cursor-wait has-[:disabled]:opacity-60 ${
            value === o.value ? 'border-zinc-300 bg-zinc-800' : 'border-zinc-800 hover:border-zinc-600'
          }`}
        >
          <input
            type="radio" name={name} value={o.value} checked={value === o.value} disabled={disabled}
            onChange={() => onChange(o.value)} aria-describedby={`${name}-${o.value}`}
            className="mt-0.5 h-4 w-4 shrink-0 accent-brand-red focus:outline-none"
          />
          <span className="min-w-0">
            <span className="block text-sm font-semibold text-white">{o.label}</span>
            <span id={`${name}-${o.value}`} aria-hidden="true" className="mt-0.5 block text-xs leading-snug text-zinc-400">{o.description}</span>
          </span>
        </label>
      ))}
    </div>
  )
}

/** Sticky bar shown while edits are unsaved (and briefly after a save). */
export function SaveBar({ changed, saving, justSaved, onSave, onDiscard }: {
  changed: number
  saving: boolean
  justSaved: boolean
  onSave: () => void
  onDiscard: () => void
}) {
  const dirty = changed > 0
  return (
    <div role="region" aria-label="Save changes"
      className="fixed bottom-0 inset-x-0 lg:left-60 z-30 border-t border-zinc-800 bg-zinc-950/95 backdrop-blur pb-[env(safe-area-inset-bottom)]">
      <div className="mx-auto max-w-5xl px-4 sm:px-6 lg:px-8 py-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm font-medium text-zinc-300" aria-live="polite">
          {saving ? 'Saving changes…'
            : !dirty && justSaved ? <span className="inline-flex items-center gap-1.5 text-emerald-400"><Check className="w-4 h-4" aria-hidden="true" /> All changes saved</span>
            : `Unsaved changes: ${changed} ${changed === 1 ? 'setting' : 'settings'}`}
        </p>
        {dirty && (
          <div className="grid grid-cols-2 gap-2 sm:flex">
            <button type="button" onClick={onDiscard} disabled={saving}
              className="inline-flex min-h-11 items-center justify-center gap-2 px-4 rounded-lg border border-zinc-700 text-sm font-semibold text-zinc-200 hover:bg-zinc-800 transition-colors disabled:opacity-50">
              <RotateCcw className="w-4 h-4" aria-hidden="true" /> Discard
            </button>
            <button type="button" onClick={onSave} disabled={saving}
              className="inline-flex min-h-11 items-center justify-center gap-2 px-5 rounded-lg bg-brand-red hover:bg-red-700 text-sm font-bold text-white transition-colors disabled:opacity-60">
              {saving ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <Check className="w-4 h-4" aria-hidden="true" />}
              {saving ? 'Saving…' : 'Save changes'}
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
