'use client'

import { useState, type FormEvent } from 'react'
import { KeyRound, Loader2, Pencil, Plus, Trash2 } from 'lucide-react'
import { Field, inputClass } from '@/components/admin/settings/settings-ui'
import { ConfirmDialog, dangerButton, primaryButton, quietButton, request } from '@/components/admin/vouchers/shared'
import { formatAddressLines } from '@/lib/account/address-book'
import { NOTES_MAX, REASON_MAX } from '@/lib/customers/console'
import { Card, type CustomerDetail, type TabProps } from './parts'

export function ProfileTab(props: TabProps) {
  return (
    <>
      <DetailsForm {...props} />
      <Addresses {...props} />
      <Account {...props} />
    </>
  )
}

const urlOf = (data: CustomerDetail, path = '') => `/api/admin/customers/${data.customer.id}${path}`

function DetailsForm({ data, run }: TabProps) {
  const saved = { full_name: data.customer.full_name ?? '', phone: data.customer.phone ?? '', internal_notes: data.notes }
  // Only what was edited, so saving a note cannot undo a phone number somebody else has just changed.
  const [edits, setEdits] = useState<Partial<typeof saved>>({})
  const [saving, setSaving] = useState(false)
  const now = { ...saved, ...edits }
  const changed = Object.fromEntries(Object.entries(edits).filter(([key, value]) => value !== saved[key as keyof typeof saved]))
  const dirty = Object.keys(changed).length > 0

  async function save(e: FormEvent) {
    e.preventDefault()
    setSaving(true)
    if (await run(() => request(urlOf(data), 'PATCH', changed), 'Details saved.')) setEdits({})
    setSaving(false)
  }

  return (
    <Card title="Contact details">
      <form onSubmit={save} data-unsaved={dirty}>
        <fieldset disabled={!!data.locked || saving} className="space-y-4">
          <legend className="sr-only">Contact details and staff notes</legend>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="customer-name" label="Name">
              <input id="customer-name" className={inputClass} value={now.full_name} maxLength={100} autoComplete="off" onChange={(e) => setEdits({ ...edits, full_name: e.target.value })} />
            </Field>
            <Field id="customer-phone" label="Phone number">
              <input id="customer-phone" type="tel" className={inputClass} value={now.phone} maxLength={30} autoComplete="off" onChange={(e) => setEdits({ ...edits, phone: e.target.value })} />
            </Field>
          </div>
          <Field id="customer-notes" label="Staff notes" hint="Only staff see this. The customer never does."
            counter={<span className="text-xs tabular-nums text-zinc-400">{now.internal_notes.length}/{NOTES_MAX}</span>}>
            <textarea id="customer-notes" rows={4} className={inputClass} value={now.internal_notes} maxLength={NOTES_MAX} aria-describedby="customer-notes-hint"
              onChange={(e) => setEdits({ ...edits, internal_notes: e.target.value })} />
          </Field>
          <button type="submit" className={primaryButton} disabled={!dirty || saving}>
            {saving && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}Save details
          </button>
        </fieldset>
      </form>
    </Card>
  )
}

const BLANK = { label: 'Home', recipient_name: '', phone: '', address_line1: '', address_line2: '', city: '', county: '', postcode: '', delivery_notes: '', is_default: false }
type AddressForm = typeof BLANK
const ADDRESS_FIELDS: { key: Exclude<keyof AddressForm, 'is_default'>; label: string; max: number }[] = [
  { key: 'address_line1', label: 'Address line 1', max: 120 }, { key: 'address_line2', label: 'Address line 2 (optional)', max: 120 },
  { key: 'city', label: 'Town or city', max: 120 }, { key: 'postcode', label: 'Postcode', max: 10 },
  { key: 'county', label: 'County (optional)', max: 120 }, { key: 'label', label: 'Label', max: 40 },
  { key: 'recipient_name', label: 'Recipient (optional)', max: 100 }, { key: 'phone', label: 'Phone for delivery (optional)', max: 30 },
  { key: 'delivery_notes', label: 'Delivery notes (optional)', max: 300 },
]

function Addresses({ data, run }: TabProps) {
  /** The address being edited, 'new' for one being added. */
  const [editing, setEditing] = useState<string | null>(null)
  const [form, setForm] = useState(BLANK)
  const [saving, setSaving] = useState(false)
  const [deleting, setDeleting] = useState<CustomerDetail['addresses'][number] | null>(null)
  const locked = !!data.locked

  function open(address?: CustomerDetail['addresses'][number]) {
    setForm(address ? (Object.fromEntries(Object.keys(BLANK).map((key) => [key, address[key as keyof AddressForm] ?? ''])) as AddressForm) : BLANK)
    setEditing(address?.id ?? 'new')
  }
  async function save(e: FormEvent) {
    e.preventDefault()
    setSaving(true)
    const saved = await run(() => (editing === 'new'
      ? request(urlOf(data, '/addresses'), 'POST', form)
      : request(urlOf(data, `/addresses/${editing}`), 'PATCH', form)), 'Address saved.')
    if (saved) setEditing(null)
    setSaving(false)
  }

  return (
    <Card title="Delivery addresses">
      {data.addresses.length === 0 && <p className="text-sm text-zinc-400">No saved addresses.</p>}
      <ul className="divide-y divide-white/8">
        {data.addresses.map((a) => (
          <li key={a.id} className="flex items-start justify-between gap-3 py-3 first:pt-0">
            <div className="min-w-0 text-sm text-zinc-300 [overflow-wrap:anywhere]">
              <p className="font-semibold text-white">{a.label}{a.is_default && <span className="ml-2 text-xs font-normal text-zinc-400">Default</span>}</p>
              <p>{formatAddressLines(a).join(', ')}</p>
              {(a.recipient_name || a.phone) && <p className="text-zinc-400">{[a.recipient_name, a.phone].filter(Boolean).join(', ')}</p>}
              {a.delivery_notes && <p className="text-zinc-400">{a.delivery_notes}</p>}
            </div>
            <div className="flex shrink-0 gap-1">
              <button type="button" disabled={locked} aria-label={`Edit ${a.label} address, ${a.address_line1}`} className={`${quietButton} px-3`} onClick={() => open(a)}><Pencil className="h-4 w-4" aria-hidden="true" /></button>
              <button type="button" disabled={locked} aria-label={`Delete ${a.label} address, ${a.address_line1}`} className={`${dangerButton} px-3`} onClick={() => setDeleting(a)}><Trash2 className="h-4 w-4" aria-hidden="true" /></button>
            </div>
          </li>
        ))}
      </ul>
      {editing ? (
        <form onSubmit={save} noValidate data-unsaved="true" aria-label={editing === 'new' ? 'New address' : 'Edit address'} className="space-y-4 border-t border-white/8 pt-4">
          <fieldset disabled={saving} className="grid gap-4 sm:grid-cols-2">
            {ADDRESS_FIELDS.map(({ key, label, max }, i) => (
              <Field key={key} id={`address-${key}`} label={label}>
                <input id={`address-${key}`} className={inputClass} value={form[key]} maxLength={max} autoComplete="off" autoFocus={i === 0} onChange={(e) => setForm({ ...form, [key]: e.target.value })} />
              </Field>
            ))}
            <label className="flex min-h-11 items-center gap-3 self-end text-sm">
              <input type="checkbox" className="h-5 w-5 accent-brand-red" checked={form.is_default} onChange={(e) => setForm({ ...form, is_default: e.target.checked })}
                disabled={!!data.addresses.find((a) => a.id === editing)?.is_default} />
              Default address
            </label>
          </fieldset>
          <div className="flex flex-wrap gap-2">
            <button type="submit" className={primaryButton} disabled={saving}>{saving && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}Save address</button>
            <button type="button" className={quietButton} onClick={() => setEditing(null)} disabled={saving}>Cancel</button>
          </div>
        </form>
      ) : (
        <button type="button" className={quietButton} disabled={locked} onClick={() => open()}><Plus className="h-4 w-4" aria-hidden="true" />Add address</button>
      )}
      {deleting && (
        <ConfirmDialog title="Delete this address?" confirmLabel="Delete address" onClose={() => setDeleting(null)}
          onConfirm={async () => { await run(() => request(urlOf(data, `/addresses/${deleting.id}`), 'DELETE'), 'Address deleted.') }}>
          <p>{formatAddressLines(deleting).join(', ')}</p>
          <p>It goes from the customer’s account too. Past orders keep their address.</p>
        </ConfirmDialog>
      )}
    </Card>
  )
}

function Account({ data, run }: TabProps) {
  const [asking, setAsking] = useState<'suspend' | 'reactivate' | 'reset' | null>(null)
  const [reason, setReason] = useState('')
  const { is_suspended: suspended, email } = data.customer
  const locked = !!data.locked
  const done = () => { setAsking(null); setReason('') }
  const setSuspended = (is_suspended: boolean) => async () => {
    await run(() => request(urlOf(data), 'PATCH', { is_suspended, ...(is_suspended && { reason }) }), is_suspended ? 'Account suspended.' : 'Account active again.')
  }

  return (
    <Card title="Account">
      <p className="text-sm text-zinc-300">
        {suspended ? 'Suspended. This customer cannot place online orders.' : 'Active. This customer can order online.'}
      </p>
      <div className="flex flex-wrap gap-2">
        {suspended
          ? <button type="button" className={primaryButton} disabled={locked} onClick={() => setAsking('reactivate')}>Reactivate account</button>
          : <button type="button" className={dangerButton} disabled={locked} onClick={() => setAsking('suspend')}>Suspend account</button>}
        <button type="button" className={quietButton} disabled={locked || !email} onClick={() => setAsking('reset')}><KeyRound className="h-4 w-4" aria-hidden="true" />Send password reset</button>
      </div>
      {asking === 'suspend' && (
        <ConfirmDialog title="Suspend this account?" confirmLabel="Suspend account" blocked={!reason.trim()} onClose={done} onConfirm={setSuspended(true)}>
          <p>They can still sign in, but checkout will ask them to call the shop. This also covers guest orders using {email ?? 'their email'}. Orders already placed carry on.</p>
          <Field id="suspend-reason" label="Reason" hint="Kept in the activity list. The customer does not see it.">
            <input id="suspend-reason" className={inputClass} value={reason} maxLength={REASON_MAX} onChange={(e) => setReason(e.target.value)} />
          </Field>
        </ConfirmDialog>
      )}
      {asking === 'reactivate' && (
        <ConfirmDialog title="Reactivate this account?" danger={false} confirmLabel="Reactivate account" onClose={done} onConfirm={setSuspended(false)}>
          <p>They will be able to order online again straight away.</p>
        </ConfirmDialog>
      )}
      {asking === 'reset' && (
        <ConfirmDialog title="Send a password reset?" danger={false} confirmLabel="Send email" onClose={done}
          onConfirm={async () => { await run(() => request(urlOf(data, '/password-reset'), 'POST'), `Password reset email sent to ${email}.`) }}>
          <p>An email with a link to choose a new password goes to <strong className="text-white [overflow-wrap:anywhere]">{email}</strong>. Their current password works until they use it.</p>
        </ConfirmDialog>
      )}
    </Card>
  )
}
