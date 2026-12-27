'use client'

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import toast from 'react-hot-toast'
import { Download, Loader2, Pencil, Plus, Search, Trash2, X } from 'lucide-react'
import { Field, Switch, inputClass } from '@/components/admin/settings/settings-ui'
import {
  EXPENSE_CATEGORIES, LIMITS, PAYMENT_METHODS, categoryLabel, expenseTotals, expensesCsv, matchesSearch,
  paymentMethodLabel, penceToPounds, poundsToPence, suggestInputVat,
  type Expense, type ExpenseCategory, type PaymentMethod,
} from '@/lib/reports/expenses'
import { londonToday, presetRange, type DateRange, type PeriodPreset } from '@/lib/reports/periods'

const PERIODS: { id: PeriodPreset; label: string }[] = [
  { id: 'this_month', label: 'This month' },
  { id: 'last_month', label: 'Last month' },
  { id: 'tax_year', label: 'UK tax year' },
  { id: 'custom', label: 'Custom' },
]

const gbp = (pence: number) => `£${(pence / 100).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
const shortDate = (ymd: string) => new Date(`${ymd}T12:00:00Z`).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' })

interface Draft {
  expense_date: string
  category: ExpenseCategory | ''
  description: string
  supplier: string
  amount: string
  vat_reclaimable: boolean
  vat: string
  vatEdited: boolean
  payment_method: PaymentMethod | ''
  reference: string
  notes: string
}

const emptyDraft = (): Draft => ({
  expense_date: londonToday(new Date()), category: '', description: '', supplier: '', amount: '',
  vat_reclaimable: false, vat: '', vatEdited: false, payment_method: '', reference: '', notes: '',
})

const draftOf = (e: Expense): Draft => ({
  expense_date: e.expense_date, category: e.category, description: e.description, supplier: e.supplier ?? '',
  amount: penceToPounds(e.amount_pence), vat_reclaimable: e.vat_reclaimable,
  vat: e.vat_reclaimable ? penceToPounds(e.vat_pence) : '', vatEdited: true,
  payment_method: e.payment_method, reference: e.reference ?? '', notes: e.notes ?? '',
})

export function ExpensesClient({ vatRegistered }: { vatRegistered: boolean }) {
  const [period, setPeriod] = useState<PeriodPreset>('this_month')
  const [custom, setCustom] = useState<DateRange>(() => presetRange('this_month', new Date()))
  const [category, setCategory] = useState('')
  const [method, setMethod] = useState('')
  const [q, setQ] = useState('')
  const [result, setResult] = useState<{ key: string; rows: Expense[]; truncated: boolean; error: string | null } | null>(null)
  const [reloads, setReloads] = useState(0)
  const [editing, setEditing] = useState<Expense | 'new' | null>(null)
  const [deleting, setDeleting] = useState<Expense | null>(null)

  const range = period === 'custom' ? custom : presetRange(period, new Date())
  const rangeValid = !!range.from && !!range.to && range.from <= range.to
  // One key per server query; "loading" is simply "the result is for another key".
  const key = `${range.from}|${range.to}|${category}|${method}|${reloads}`
  const loading = rangeValid && result?.key !== key
  const rows = result?.rows ?? []
  const truncated = result?.truncated ?? false
  const error = result?.key === key ? result.error : null
  const load = () => setReloads((n) => n + 1)

  // Refetch when the server-side filters change; search filters locally and instantly.
  // State is only written from the fetch callbacks, and a stale response is ignored.
  useEffect(() => {
    if (!rangeValid) return
    let active = true
    const sp = new URLSearchParams({ from: range.from, to: range.to })
    if (category) sp.set('category', category)
    if (method) sp.set('payment_method', method)
    fetch(`/api/admin/expenses?${sp}`)
      .then(async (r) => {
        const body = await r.json()
        if (!r.ok) throw new Error(body.error ?? 'Could not load expenses')
        return body as { expenses: Expense[]; truncated: boolean }
      })
      .then((body) => { if (active) setResult({ key, rows: body.expenses, truncated: body.truncated, error: null }) })
      .catch((e: Error) => { if (active) setResult((prev) => ({ key, rows: prev?.rows ?? [], truncated: false, error: e.message })) })
    return () => { active = false }
  }, [key]) // eslint-disable-line react-hooks/exhaustive-deps

  const shown = rows.filter((r) => matchesSearch(r, q))
  const totals = expenseTotals(shown, vatRegistered)

  function exportCsv() {
    const blob = new Blob([`﻿${expensesCsv(shown, vatRegistered)}`], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `expenses_${range.from}_to_${range.to}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  async function confirmDelete() {
    if (!deleting) return
    const res = await fetch(`/api/admin/expenses/${deleting.id}`, { method: 'DELETE' })
    const body = await res.json().catch(() => ({}))
    if (!res.ok) { toast.error(body.error ?? 'Could not delete'); return }
    setResult((prev) => prev && { ...prev, rows: prev.rows.filter((r) => r.id !== deleting.id) })
    setDeleting(null)
    toast.success('Expense deleted')
  }

  function saved(isNew: boolean) {
    setEditing(null)
    toast.success(isNew ? 'Expense added' : 'Expense updated')
    // The saved row may now fall outside the filters, so reload rather than patch.
    load()
  }

  const selectClass = `${inputClass} pr-8`

  return (
    <div className="space-y-5">
      {/* Filters */}
      <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap gap-2" role="group" aria-label="Period">
          {PERIODS.map((p) => (
            <button
              key={p.id}
              type="button"
              aria-pressed={period === p.id}
              onClick={() => setPeriod(p.id)}
              className={`min-h-11 rounded-full border px-4 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-red ${period === p.id ? 'bg-brand-red border-brand-red text-white' : 'border-white/10 text-zinc-300 hover:bg-white/5'}`}
            >
              {p.label}
            </button>
          ))}
        </div>
        {period === 'custom' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field id="exp-from" label="From">
              <input id="exp-from" type="date" value={custom.from} max={custom.to || undefined} onChange={(e) => setCustom((c) => ({ ...c, from: e.target.value }))} className={inputClass} />
            </Field>
            <Field id="exp-to" label="To" error={rangeValid ? undefined : 'Pick a start date on or before the end date.'}>
              <input id="exp-to" type="date" value={custom.to} min={custom.from || undefined} onChange={(e) => setCustom((c) => ({ ...c, to: e.target.value }))} className={inputClass} aria-invalid={!rangeValid} />
            </Field>
          </div>
        )}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_1.4fr] gap-3">
          <label className="block min-w-0">
            <span className="sr-only">Category</span>
            <select value={category} onChange={(e) => setCategory(e.target.value)} className={selectClass}>
              <option value="">All categories</option>
              {EXPENSE_CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
            </select>
          </label>
          <label className="block min-w-0">
            <span className="sr-only">Payment method</span>
            <select value={method} onChange={(e) => setMethod(e.target.value)} className={selectClass}>
              <option value="">All payment methods</option>
              {PAYMENT_METHODS.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
            </select>
          </label>
          <label className="relative block min-w-0 sm:col-span-2 lg:col-span-1">
            <span className="sr-only">Search expenses</span>
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-500" aria-hidden="true" />
            <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Supplier, description or reference" className={`${inputClass} pl-10`} />
          </label>
        </div>
      </div>

      {/* KPIs */}
      <dl className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[
          ['Total expenses (gross)', gbp(totals.grossPence)],
          [vatRegistered ? 'Reclaimable input VAT' : 'VAT on invoices (not reclaimable)', gbp(totals.vatPence)],
          [vatRegistered ? 'Net ex-VAT expenses' : 'Cost in Profit & Loss', gbp(totals.netPence)],
          ['Expense count', String(totals.count)],
        ].map(([label, value]) => (
          <div key={label} className="bg-zinc-900 border border-zinc-800 rounded-2xl p-4 min-w-0">
            <dt className="text-xs font-semibold text-zinc-400">{label}</dt>
            <dd className="mt-1 text-lg sm:text-2xl font-black text-white tabular-nums truncate">{loading ? '—' : value}</dd>
          </div>
        ))}
      </dl>

      {/* Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-zinc-400 tabular-nums" aria-live="polite">
          {loading ? 'Loading…' : `${shown.length} expense${shown.length === 1 ? '' : 's'} · ${shortDate(range.from)} – ${shortDate(range.to)}`}
        </p>
        <div className="flex gap-2">
          <button type="button" onClick={exportCsv} disabled={loading || shown.length === 0}
            className="min-h-11 inline-flex items-center gap-2 rounded-xl border border-white/10 px-4 text-sm font-semibold text-zinc-200 hover:bg-white/5 disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-red">
            <Download className="w-4 h-4" aria-hidden="true" />Export CSV
          </button>
          <button type="button" onClick={() => setEditing('new')}
            className="min-h-11 inline-flex items-center gap-2 rounded-xl bg-brand-red px-4 text-sm font-bold text-white hover:bg-red-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white">
            <Plus className="w-4 h-4" aria-hidden="true" />Add expense
          </button>
        </div>
      </div>

      {truncated && <p role="status" className="text-sm text-amber-300">Showing the first 5,000 expenses. Narrow the dates to see the rest.</p>}

      {/* List */}
      {error ? (
        <div role="alert" className="bg-zinc-900 border border-red-500/40 rounded-2xl p-5 text-sm text-red-300 flex flex-wrap items-center gap-3">
          {error}
          <button type="button" onClick={load} className="min-h-11 rounded-lg border border-white/10 px-3 text-zinc-200 hover:bg-white/5">Try again</button>
        </div>
      ) : loading ? (
        <div className="flex justify-center py-12"><Loader2 className="w-6 h-6 animate-spin text-zinc-500" aria-label="Loading" /></div>
      ) : shown.length === 0 ? (
        <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-8 text-center text-sm text-zinc-400">
          {rows.length === 0 ? 'No expenses in this period yet. Add the first one.' : 'No expenses match your search.'}
        </div>
      ) : (
        <ul className="bg-zinc-900 border border-zinc-800 rounded-2xl divide-y divide-zinc-800">
          {shown.map((e) => (
            <li key={e.id} className="p-4 grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 md:grid-cols-[7rem_1fr_9rem_7rem_7rem_auto] md:items-center">
              <p className="text-xs text-zinc-400 tabular-nums md:text-sm md:text-zinc-300 order-1 md:order-none">{shortDate(e.expense_date)}</p>
              <div className="min-w-0 col-span-2 md:col-span-1 order-3 md:order-none">
                <p className="text-sm font-semibold text-white truncate">{e.description}</p>
                <p className="text-xs text-zinc-500 truncate">
                  {[e.supplier, e.reference && `Ref ${e.reference}`].filter(Boolean).join(' · ') || '—'}
                </p>
              </div>
              <p className="text-xs text-zinc-400 order-4 md:order-none col-span-2 md:col-span-1 truncate">
                {categoryLabel(e.category)} · {paymentMethodLabel(e.payment_method)}
              </p>
              <p className="text-sm font-bold text-white tabular-nums text-right order-2 md:order-none">{gbp(e.amount_pence)}</p>
              <p className="text-xs text-zinc-400 tabular-nums md:text-right order-5 md:order-none">
                {e.vat_reclaimable ? `VAT ${gbp(e.vat_pence)}` : 'No VAT'}
              </p>
              <div className="flex gap-1 justify-end order-6 md:order-none">
                <button type="button" onClick={() => setEditing(e)} aria-label={`Edit ${e.description}`}
                  className="w-11 h-11 inline-flex items-center justify-center rounded-lg text-zinc-400 hover:text-white hover:bg-white/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-red">
                  <Pencil className="w-4 h-4" aria-hidden="true" />
                </button>
                <button type="button" onClick={() => setDeleting(e)} aria-label={`Delete ${e.description}`}
                  className="w-11 h-11 inline-flex items-center justify-center rounded-lg text-zinc-400 hover:text-red-300 hover:bg-red-500/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-red">
                  <Trash2 className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {editing && <ExpenseForm expense={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onSaved={saved} />}

      {deleting && (
        <Modal title="Delete expense?" onClose={() => setDeleting(null)}>
          <p className="text-sm text-zinc-300">
            <span className="font-semibold text-white">{deleting.description}</span>, {gbp(deleting.amount_pence)} on {shortDate(deleting.expense_date)}. This cannot be undone.
          </p>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setDeleting(null)} className="min-h-11 rounded-xl border border-white/10 px-4 text-sm font-semibold text-zinc-200 hover:bg-white/5">Cancel</button>
            <button type="button" onClick={confirmDelete} className="min-h-11 rounded-xl bg-brand-red px-4 text-sm font-bold text-white hover:bg-red-700">Delete expense</button>
          </div>
        </Modal>
      )}
    </div>
  )
}

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const panel = useRef<HTMLDivElement>(null)
  const close = useRef(onClose)
  useEffect(() => { close.current = onClose })
  // Mount-only: focus in, Escape closes, page stops scrolling, focus returns on close.
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null
    panel.current?.querySelector<HTMLElement>('input, select, textarea, button:not([data-close])')?.focus()
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close.current() }
    document.addEventListener('keydown', onKey)
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = overflow
      opener?.focus()
    }
  }, [])
  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 p-0 sm:p-4" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div ref={panel} role="dialog" aria-modal="true" aria-labelledby="exp-modal-title"
        className="w-full sm:max-w-lg max-h-[92dvh] overflow-y-auto bg-zinc-900 border border-zinc-800 rounded-t-2xl sm:rounded-2xl p-5 space-y-4">
        <div className="flex items-center justify-between gap-3">
          <h2 id="exp-modal-title" className="text-lg font-bold text-white">{title}</h2>
          <button type="button" data-close onClick={onClose} aria-label="Close" className="w-11 h-11 inline-flex items-center justify-center rounded-lg text-zinc-400 hover:text-white hover:bg-white/5">
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>
        {children}
      </div>
    </div>
  )
}

function ExpenseForm({ expense, onClose, onSaved }: {
  expense: Expense | null
  onClose: () => void
  onSaved: (isNew: boolean) => void
}) {
  const [d, setD] = useState<Draft>(() => (expense ? draftOf(expense) : emptyDraft()))
  const [saving, setSaving] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((p) => ({ ...p, [k]: v }))

  const amountPence = poundsToPence(d.amount)
  const suggested = amountPence ? suggestInputVat(amountPence) : 0
  // Until staff type their own VAT figure, it follows the amount at the standard rate.
  const vatText = d.vat_reclaimable && !d.vatEdited ? (amountPence ? penceToPounds(suggested) : '') : d.vat
  const vatPence = d.vat_reclaimable ? poundsToPence(vatText || '0') : 0

  const amountError = d.amount && amountPence === null ? 'Enter an amount like 12.50' : undefined
  const vatError = d.vat_reclaimable && vatText && vatPence === null ? 'Enter VAT like 2.08'
    : vatPence !== null && amountPence !== null && vatPence > amountPence ? 'VAT cannot be more than the amount paid' : undefined

  async function submit(e: FormEvent) {
    e.preventDefault()
    setErr(null)
    if (!amountPence || amountPence <= 0) { setErr('Enter the amount paid.'); return }
    if (vatPence === null || vatError) { setErr(vatError ?? 'Check the VAT amount.'); return }
    setSaving(true)
    const payload = {
      expense_date: d.expense_date, category: d.category, description: d.description, supplier: d.supplier,
      amount_pence: amountPence, vat_reclaimable: d.vat_reclaimable, vat_pence: vatPence,
      payment_method: d.payment_method, reference: d.reference, notes: d.notes,
    }
    const res = await fetch(expense ? `/api/admin/expenses/${expense.id}` : '/api/admin/expenses', {
      method: expense ? 'PATCH' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })
    const body = await res.json().catch(() => ({}))
    setSaving(false)
    if (!res.ok) { setErr(body.error ?? 'Could not save'); return }
    onSaved(!expense)
  }

  return (
    <Modal title={expense ? 'Edit expense' : 'Add expense'} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4" noValidate>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Field id="exp-date" label="Date">
            <input id="exp-date" type="date" required value={d.expense_date} onChange={(e) => set('expense_date', e.target.value)} className={inputClass} />
          </Field>
          <Field id="exp-amount" label="Amount paid (£, incl. VAT)" error={amountError}>
            <input id="exp-amount" inputMode="decimal" autoComplete="off" required placeholder="0.00" value={d.amount}
              onChange={(e) => set('amount', e.target.value)} aria-invalid={!!amountError} className={`${inputClass} tabular-nums`} />
          </Field>
        </div>
        <Field id="exp-desc" label="Description">
          <input id="exp-desc" required maxLength={LIMITS.description} value={d.description} onChange={(e) => set('description', e.target.value)} placeholder="e.g. Weekly chicken order" className={inputClass} />
        </Field>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Field id="exp-cat" label="Category">
            <select id="exp-cat" required value={d.category} onChange={(e) => set('category', e.target.value as ExpenseCategory)} className={inputClass}>
              <option value="" disabled>Choose…</option>
              {EXPENSE_CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
            </select>
          </Field>
          <Field id="exp-method" label="Paid by">
            <select id="exp-method" required value={d.payment_method} onChange={(e) => set('payment_method', e.target.value as PaymentMethod)} className={inputClass}>
              <option value="" disabled>Choose…</option>
              {PAYMENT_METHODS.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
            </select>
          </Field>
          <Field id="exp-supplier" label="Supplier (optional)">
            <input id="exp-supplier" maxLength={LIMITS.supplier} value={d.supplier} onChange={(e) => set('supplier', e.target.value)} className={inputClass} />
          </Field>
          <Field id="exp-ref" label="Invoice / receipt no. (optional)">
            <input id="exp-ref" maxLength={LIMITS.reference} value={d.reference} onChange={(e) => set('reference', e.target.value)} className={inputClass} />
          </Field>
        </div>

        <div className="rounded-xl border border-zinc-800 p-3 space-y-3">
          <div className="flex items-center justify-between gap-3">
            <span id="exp-vat-label" className="text-sm font-semibold text-zinc-200">Includes reclaimable VAT</span>
            <Switch checked={d.vat_reclaimable} labelledBy="exp-vat-label" onChange={() => setD((p) => ({ ...p, vat_reclaimable: !p.vat_reclaimable, vat: '', vatEdited: false }))} />
          </div>
          {d.vat_reclaimable && (
            <Field id="exp-vat" label="Input VAT (£)" error={vatError}
              hint={d.vatEdited ? `Standard rate would be £${penceToPounds(suggested)}.` : 'Worked out at 20%. Change it for mixed-rate invoices.'}>
              <div className="flex gap-2">
                <input id="exp-vat" inputMode="decimal" autoComplete="off" value={vatText} aria-invalid={!!vatError}
                  onChange={(e) => setD((p) => ({ ...p, vat: e.target.value, vatEdited: true }))} className={`${inputClass} tabular-nums`} />
                {d.vatEdited && (
                  <button type="button" onClick={() => setD((p) => ({ ...p, vat: '', vatEdited: false }))}
                    className="min-h-11 shrink-0 rounded-lg border border-white/10 px-3 text-sm text-zinc-200 hover:bg-white/5">Use 20%</button>
                )}
              </div>
            </Field>
          )}
        </div>

        <Field id="exp-notes" label="Notes (optional)">
          <textarea id="exp-notes" rows={2} maxLength={LIMITS.notes} value={d.notes} onChange={(e) => set('notes', e.target.value)} className={inputClass} />
        </Field>

        {err && <p role="alert" className="text-sm font-medium text-red-400">{err}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="min-h-11 rounded-xl border border-white/10 px-4 text-sm font-semibold text-zinc-200 hover:bg-white/5">Cancel</button>
          <button type="submit" disabled={saving} className="min-h-11 inline-flex items-center gap-2 rounded-xl bg-brand-red px-4 text-sm font-bold text-white hover:bg-red-700 disabled:opacity-50">
            {saving && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}{expense ? 'Save changes' : 'Add expense'}
          </button>
        </div>
      </form>
    </Modal>
  )
}
