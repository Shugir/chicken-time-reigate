'use client'

import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { Loader2 } from 'lucide-react'

/** Small pieces shared by the voucher screens. */

export class ApiError extends Error {
  constructor(message: string, readonly field?: string) { super(message) }
}

/** Calls /api/admin/vouchers/{path}. */
export const api = <T,>(path: string, method = 'GET', body?: unknown) => request<T>(`/api/admin/vouchers/${path}`, method, body)

/** Sends and reads JSON. Throws an ApiError with a sentence fit to show. */
export async function request<T>(url: string, method = 'GET', body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method, ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
  }).catch(() => { throw new ApiError('No connection. Check the internet and try again.') })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new ApiError(data.error ?? 'Something went wrong. Please try again.', data.field)
  return data as T
}
export const messageOf = (err: unknown) => (err instanceof Error ? err.message : 'Something went wrong. Please try again.')

const focus = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-red focus-visible:ring-offset-2 focus-visible:ring-offset-zinc-950'
const button = `inline-flex min-h-11 items-center justify-center gap-2 rounded-lg px-4 text-sm font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${focus}`
export const primaryButton = `${button} bg-brand-red text-white hover:bg-red-700`
export const quietButton = `${button} border border-white/10 text-zinc-200 hover:bg-white/5`
export const dangerButton = `${button} border border-red-500/40 text-red-300 hover:bg-red-500/10`

const segment = (on: boolean) => `min-h-11 rounded-lg border px-3.5 text-sm font-semibold transition-colors ${focus} ${on ? 'border-brand-red bg-brand-red text-white' : 'border-white/10 text-zinc-300 hover:bg-white/5'}`

export const ukDay = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { timeZone: 'Europe/London', day: 'numeric', month: 'short', year: 'numeric' })
export const ukTime = (iso: string) => new Date(iso).toLocaleString('en-GB', { timeZone: 'Europe/London', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
export const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en-GB')} ${n === 1 ? one : many}`

export const Alert = ({ children }: { children: ReactNode }) => (
  <p role="alert" className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">{children}</p>
)
export const Notice = ({ children }: { children: ReactNode }) => (
  <p className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-200">{children}</p>
)
export const Empty = ({ children }: { children: ReactNode }) => (
  <p className="rounded-xl border border-white/8 px-4 py-10 text-center text-sm text-zinc-400">{children}</p>
)
export const Skeleton = () => (
  <div className="space-y-2" aria-busy="true">{[0, 1, 2].map((i) => <div key={i} className="h-20 animate-pulse rounded-xl bg-white/5" />)}</div>
)

/** Tabs with arrow-key movement. The panel is `{prefix}-panel-{id}`, labelled by `{prefix}-tab-{id}`. */
export function TabList<T extends string>({ label, prefix, tabs, value, onChange }: {
  label: string; prefix: string; tabs: readonly { id: T; label: string }[]; value: T; onChange: (id: T) => void
}) {
  function onKey(e: KeyboardEvent) {
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
    if (!step) return
    const next = tabs[(tabs.findIndex((t) => t.id === value) + step + tabs.length) % tabs.length].id
    onChange(next)
    document.getElementById(`${prefix}-tab-${next}`)?.focus()
  }
  return (
    <div role="tablist" aria-label={label} onKeyDown={onKey} className="flex flex-wrap gap-2">
      {tabs.map((t) => (
        <button key={t.id} id={`${prefix}-tab-${t.id}`} type="button" role="tab" aria-selected={value === t.id} aria-controls={`${prefix}-panel-${t.id}`}
          tabIndex={value === t.id ? 0 : -1} onClick={() => onChange(t.id)} className={segment(value === t.id)}>
          {t.label}
        </button>
      ))}
    </div>
  )
}

/** One of a few settings, as a row of buttons. */
export function Segmented<T extends string>({ label, options, value, onChange }: {
  label: string; options: readonly { id: T; label: string }[]; value: T; onChange: (id: T) => void
}) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-2">
      {options.map((o) => <button key={o.id} type="button" aria-pressed={value === o.id} onClick={() => onChange(o.id)} className={segment(value === o.id)}>{o.label}</button>)}
    </div>
  )
}

/** A labelled choice of one, or of several, with a full-size touch target. */
export function Choice({ type, name, checked, onChange, disabled, title, hint }: {
  type: 'radio' | 'checkbox'; name: string; checked: boolean; onChange: () => void; disabled?: boolean; title: ReactNode; hint?: ReactNode
}) {
  return (
    <label className={`flex min-h-11 cursor-pointer items-start gap-3 rounded-lg border px-3.5 py-2.5 text-sm transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-brand-red ${
      checked ? 'border-brand-red bg-brand-red/10' : 'border-white/10 hover:bg-white/5'} ${disabled ? 'cursor-not-allowed opacity-50' : ''}`}>
      <input type={type} name={name} checked={checked} onChange={onChange} disabled={disabled} className="mt-0.5 h-4 w-4 shrink-0 accent-brand-red focus:outline-none" />
      <span className="min-w-0">
        <span className="block font-semibold text-zinc-100">{title}</span>
        {hint && <span className="mt-0.5 block text-xs text-zinc-400">{hint}</span>}
      </span>
    </label>
  )
}

/** Asks before something that cannot be undone. The browser traps focus and closes it on Escape. */
export function ConfirmDialog({ title, children, confirmLabel, danger = true, blocked = false, onConfirm, onClose }: {
  title: string; children: ReactNode; confirmLabel: string; danger?: boolean; blocked?: boolean; onConfirm: () => Promise<void>; onClose: () => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => { ref.current?.showModal() }, [])

  // Closing it, not just removing it, is what gives the focus back to the button that opened it.
  const close = () => ref.current?.close()

  async function confirm() {
    setBusy(true)
    setError('')
    try {
      await onConfirm()
      close()
    } catch (err) {
      setError(messageOf(err))
      setBusy(false)
    }
  }

  return (
    <dialog ref={ref} aria-labelledby="confirm-title" onClose={onClose} onCancel={(e) => { if (busy) e.preventDefault() }}
      className="m-auto w-[calc(100%-2rem)] max-w-md rounded-2xl border border-white/10 bg-[#171515] p-5 text-white backdrop:bg-black/70">
      <h2 id="confirm-title" className="text-lg font-bold">{title}</h2>
      <div className="mt-2 space-y-3 text-sm text-zinc-300">{children}{error && <Alert>{error}</Alert>}</div>
      <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <button type="button" className={quietButton} onClick={close} disabled={busy}>Cancel</button>
        <button type="button" className={danger ? `${dangerButton} bg-red-500/10` : primaryButton} onClick={confirm} disabled={busy || blocked}>
          {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}{confirmLabel}
        </button>
      </div>
    </dialog>
  )
}
