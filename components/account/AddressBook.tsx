'use client'

import { useState } from 'react'
import { Check, Loader2, MapPin, Pencil, Plus, Star, Trash2, X } from 'lucide-react'
import { formatAddressLines, labelFromAddress } from '@/lib/account/address-book'
import { inputClass, labelClass, surface } from './ui'

// The AddressBook renders its own `section`, so it sets the label itself (a region needs
// an accessible name to be a landmark, and the heading alone does not provide one).

export interface AccountAddress {
  id: string
  label: string
  recipient_name: string | null
  phone: string | null
  address_line1: string
  address_line2: string | null
  city: string
  county: string | null
  postcode: string
  delivery_notes: string | null
  is_default: boolean
  updated_at: string
}

type Draft = {
  label: string
  address_line1: string
  address_line2: string
  city: string
  county: string
  postcode: string
  phone: string
  delivery_notes: string
  is_default: boolean
}

const emptyDraft = (existingCount: number): Draft => ({
  label: labelFromAddress({ existingCount }),
  address_line1: '',
  address_line2: '',
  city: '',
  county: '',
  postcode: '',
  phone: '',
  delivery_notes: '',
  is_default: false,
})

const draftFrom = (address: AccountAddress): Draft => ({
  label: address.label,
  address_line1: address.address_line1,
  address_line2: address.address_line2 ?? '',
  city: address.city,
  county: address.county ?? '',
  postcode: address.postcode,
  phone: address.phone ?? '',
  delivery_notes: address.delivery_notes ?? '',
  is_default: address.is_default,
})

/**
 * Address book: every saved address with its label and default badge, and the four
 * actions that matter — add, edit, set as default, delete. The form reuses the same
 * inputs and surfaces as the rest of the account hub so it reads as one product.
 */
export function AddressBook({
  addresses,
  loading,
  busyId,
  error,
  onAdd,
  onUpdate,
  onSetDefault,
  onDelete,
}: {
  addresses: AccountAddress[]
  loading: boolean
  busyId: string | null
  error: string | null
  onAdd: (draft: Draft) => Promise<boolean>
  onUpdate: (id: string, draft: Draft) => Promise<boolean>
  onSetDefault: (id: string) => void
  onDelete: (id: string) => void
}) {
  const [editing, setEditing] = useState<string | 'new' | null>(null)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [saving, setSaving] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null)

  function startNew() {
    setDraft(emptyDraft(addresses.length))
    setEditing('new')
  }

  function startEdit(address: AccountAddress) {
    setDraft(draftFrom(address))
    setEditing(address.id)
  }

  function cancel() {
    setEditing(null)
    setDraft(null)
  }

  async function save() {
    if (!draft || saving) return
    setSaving(true)
    const ok = editing === 'new' ? await onAdd(draft) : await onUpdate(editing!, draft)
    setSaving(false)
    if (ok) cancel()
  }

  if (loading) {
    return <div className={`${surface} h-40 animate-pulse`} aria-hidden="true" />
  }

  return (
    <section aria-labelledby="addresses-heading" aria-label="Saved addresses" className={`${surface} p-5`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 id="addresses-heading" className="text-sm font-semibold text-brand-dark dark:text-white">
            Saved addresses
          </h3>
          <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
            These fill in automatically at checkout.
          </p>
        </div>
        {editing === null && (
          <button
            type="button"
            onClick={startNew}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-zinc-300 px-3 text-xs font-semibold text-brand-dark transition-colors hover:bg-zinc-50 dark:border-white/15 dark:text-white dark:hover:bg-white/[0.05] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-red"
          >
            <Plus size={13} aria-hidden="true" />
            Add address
          </button>
        )}
      </div>

      {error && (
        <p role="alert" className="mt-3 rounded-lg border border-red-500/25 bg-red-500/10 px-3 py-2 text-xs text-red-700 dark:text-red-300">
          {error}
        </p>
      )}

      {addresses.length === 0 && editing === null && (
        <div className="mt-4 rounded-xl border border-dashed border-zinc-300 px-4 py-8 text-center dark:border-white/15">
          <MapPin size={20} aria-hidden="true" className="mx-auto text-zinc-400 dark:text-zinc-500" />
          <p className="mt-2 text-sm font-medium text-brand-dark dark:text-white">No saved addresses yet</p>
          <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
            Save one and checkout fills itself in next time.
          </p>
        </div>
      )}

      <ul className="mt-4 space-y-2.5">
        {addresses.map((address) => (
          <li
            key={address.id}
            className="rounded-xl border border-zinc-200 px-3.5 py-3 dark:border-white/10 dark:bg-white/[0.02]"
          >
            {editing === address.id && draft ? (
              <AddressFields draft={draft} onChange={setDraft} saving={saving} onSave={save} onCancel={cancel} />
            ) : (
              <>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-brand-dark dark:text-white">
                      {address.label}
                      {address.is_default && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-brand-red/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-brand-red">
                          <Star size={9} aria-hidden="true" />
                          Default
                        </span>
                      )}
                    </p>
                    <div className="mt-1 space-y-0.5 text-xs text-zinc-600 dark:text-zinc-300">
                      {formatAddressLines(address).map((line) => (
                        <p key={line}>{line}</p>
                      ))}
                    </div>
                    {address.phone && (
                      <p className="mt-1 text-xs tabular-nums text-zinc-500 dark:text-zinc-400">{address.phone}</p>
                    )}
                    {address.delivery_notes && (
                      <p className="mt-1 text-xs italic text-zinc-500 dark:text-zinc-400">{address.delivery_notes}</p>
                    )}
                  </div>

                  <div className="flex shrink-0 items-center gap-1">
                    {!address.is_default && (
                      <button
                        type="button"
                        onClick={() => onSetDefault(address.id)}
                        disabled={busyId === address.id}
                        className="inline-flex min-h-[32px] items-center gap-1 rounded-lg px-2 text-[11px] font-medium text-zinc-500 transition-colors hover:bg-zinc-100 hover:text-brand-dark disabled:opacity-50 dark:text-zinc-400 dark:hover:bg-white/[0.06] dark:hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-red"
                      >
                        <Check size={12} aria-hidden="true" />
                        Set as default
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => startEdit(address)}
                      aria-label={`Edit ${address.label} address`}
                      className="inline-flex min-h-[32px] items-center gap-1 rounded-lg px-2 text-[11px] font-medium text-zinc-500 transition-colors hover:bg-zinc-100 hover:text-brand-dark dark:text-zinc-400 dark:hover:bg-white/[0.06] dark:hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-red"
                    >
                      <Pencil size={12} aria-hidden="true" />
                      Edit
                    </button>
                    {confirmDelete === address.id ? (
                      <span className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => { onDelete(address.id); setConfirmDelete(null) }}
                          className="inline-flex min-h-[32px] items-center rounded-lg bg-brand-red px-2 text-[11px] font-semibold text-white hover:bg-red-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-red"
                        >
                          Delete
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDelete(null)}
                          aria-label="Cancel delete"
                          className="inline-flex min-h-[32px] items-center rounded-lg px-1.5 text-zinc-500 hover:text-brand-dark dark:hover:text-white"
                        >
                          <X size={12} aria-hidden="true" />
                        </button>
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDelete(address.id)}
                        aria-label={`Delete ${address.label} address`}
                        className="inline-flex min-h-[32px] items-center gap-1 rounded-lg px-2 text-[11px] font-medium text-zinc-500 transition-colors hover:bg-red-500/10 hover:text-red-600 dark:text-zinc-400 dark:hover:text-red-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-red"
                      >
                        <Trash2 size={12} aria-hidden="true" />
                        Delete
                      </button>
                    )}
                  </div>
                </div>
              </>
            )}
          </li>
        ))}
      </ul>

      {editing === 'new' && draft && (
        <div className="mt-3 rounded-xl border border-zinc-200 px-3.5 py-3 dark:border-white/10">
          <p className="mb-3 text-sm font-semibold text-brand-dark dark:text-white">New address</p>
          <AddressFields draft={draft} onChange={setDraft} saving={saving} onSave={save} onCancel={cancel} />
        </div>
      )}
    </section>
  )
}

function AddressFields({
  draft,
  onChange,
  saving,
  onSave,
  onCancel,
}: {
  draft: Draft
  onChange: (next: Draft) => void
  saving: boolean
  onSave: () => void
  onCancel: () => void
}) {
  const field = (key: keyof Draft, label: string, placeholder: string, opts: { required?: boolean; span?: boolean } = {}) => (
    <div className={opts.span ? 'sm:col-span-2' : undefined}>
      <label htmlFor={`addr-${key}`} className={labelClass}>
        {label}
        {opts.required && <span className="text-brand-red"> *</span>}
      </label>
      <input
        id={`addr-${key}`}
        value={String(draft[key])}
        onChange={(e) => onChange({ ...draft, [key]: e.target.value })}
        placeholder={placeholder}
        className={inputClass}
      />
    </div>
  )

  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        {field('label', 'Label', 'Home, Work, Other')}
        {field('phone', 'Phone for this address', '07700 900000')}
        {field('address_line1', 'Address line 1', '12 Bell Street', { required: true, span: true })}
        {field('address_line2', 'Address line 2 (optional)', 'Flat 2', { span: true })}
        {field('city', 'Town / City', 'Reigate', { required: true })}
        {field('county', 'County (optional)', 'Surrey')}
        {field('postcode', 'Postcode', 'RH2 9AE', { required: true })}
        {field('delivery_notes', 'Delivery notes (optional)', 'Leave at the door')}
      </div>

      <label htmlFor="addr-default" className="flex cursor-pointer items-center gap-2 text-xs text-zinc-600 dark:text-zinc-300">
        <input
          id="addr-default"
          type="checkbox"
          checked={draft.is_default}
          onChange={(e) => onChange({ ...draft, is_default: e.target.checked })}
          className="h-4 w-4 rounded border-zinc-300 text-brand-red focus:ring-2 focus:ring-brand-red dark:border-white/20 dark:bg-black/30"
        />
        Make this my default address
      </label>

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={onSave}
          disabled={saving}
          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-brand-red px-4 text-xs font-semibold text-white transition-colors hover:bg-red-700 disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-red"
        >
          {saving ? <Loader2 size={13} className="animate-spin" aria-hidden="true" /> : <Check size={13} aria-hidden="true" />}
          Save address
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="inline-flex min-h-[40px] items-center rounded-xl px-3 text-xs font-medium text-zinc-600 transition-colors hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-white/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-red"
        >
          Cancel
        </button>
      </div>
    </div>
  )
}

export type { Draft as AddressDraft }
