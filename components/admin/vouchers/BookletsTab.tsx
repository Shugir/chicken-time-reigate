'use client'

import { useState } from 'react'
import toast from 'react-hot-toast'
import { Pencil, Plus, Send, Trash2 } from 'lucide-react'
import { StatusBadge, Switch } from '@/components/admin/settings/settings-ui'
import type { Booklet } from '@/lib/vouchers/booklet'
import type { Campaign } from '@/lib/vouchers/campaign'
import type { ShopDetails } from '@/lib/vouchers/print'
import { BookletEditor } from './BookletEditor'
import { Alert, api, ConfirmDialog, dangerButton, Empty, messageOf, plural, primaryButton, quietButton, Skeleton } from './shared'

export function BookletsTab({ booklets, campaigns, shop, error, reload, onIssue }: {
  booklets: Booklet[] | null
  campaigns: Campaign[] | null
  shop: ShopDetails
  error: string
  reload: () => Promise<void>
  onIssue: (bookletId: string) => void
}) {
  const [editing, setEditing] = useState<Booklet | 'new' | null>(null)
  const [deleting, setDeleting] = useState<Booklet | null>(null)
  const [busyId, setBusyId] = useState('')

  if (editing && campaigns) {
    return <BookletEditor booklet={editing === 'new' ? null : editing} campaigns={campaigns} shop={shop} onClose={() => setEditing(null)}
      onSaved={async () => { setEditing(null); await reload() }} />
  }

  async function toggle(b: Booklet) {
    setBusyId(b.id)
    try {
      await api(`booklets/${b.id}`, 'PATCH', { is_active: !b.is_active })
      await reload()
    } catch (err) {
      toast.error(messageOf(err))
    } finally {
      setBusyId('')
    }
  }

  const ready = booklets && campaigns
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-bold">Booklets</h2>
        <button type="button" className={primaryButton} onClick={() => setEditing('new')} disabled={!ready}><Plus className="h-4 w-4" aria-hidden="true" />New booklet</button>
      </div>
      {error && <Alert>{error} <button type="button" className="ml-1 min-h-6 font-semibold underline" onClick={() => void reload()}>Try again</button></Alert>}
      {!ready ? !error && <Skeleton /> : booklets.length === 0 ? (
        <Empty>No booklets yet. A booklet hands out two to four vouchers together, each with its own dates.</Empty>
      ) : (
        <ul className="grid gap-3 xl:grid-cols-2" aria-label="Booklets">
          {booklets.map((b) => {
            const slots = b.slots.map((slot) => ({ ...slot, campaign: campaigns.find((c) => c.id === slot.campaign_id) }))
            const blocked = slots.some((s) => !s.campaign?.is_active)
            return (
              <li key={b.id} className="flex flex-col rounded-xl border border-white/8 bg-[#171515] p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="break-words font-bold">{b.title}</h3>
                    {b.headline_savings_text && <p className="mt-0.5 break-words text-sm text-zinc-300">{b.headline_savings_text}</p>}
                  </div>
                  <Switch checked={b.is_active} onChange={() => void toggle(b)} disabled={busyId === b.id} label={`${b.title} active`} />
                </div>
                <ol className="mt-3 space-y-1.5 text-sm">
                  {slots.map((s, i) => (
                    <li key={i} className="flex flex-wrap justify-between gap-x-3">
                      <span className="min-w-0 break-words text-zinc-200">{s.label && <strong className="mr-1.5">{s.label}</strong>}{s.campaign?.customer_title ?? 'Removed campaign'}{!s.campaign?.is_active && <span className="text-amber-300"> (switched off)</span>}</span>
                      <span className="tabular-nums text-zinc-400">Day {s.start_offset_days + 1}{s.duration_days > 1 && ` to ${s.start_offset_days + s.duration_days}`}</span>
                    </li>
                  ))}
                </ol>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <StatusBadge tone={b.is_active ? 'good' : 'neutral'}>{b.is_active ? 'Active' : 'Off'}</StatusBadge>
                  <span className="text-xs tabular-nums text-zinc-400">{plural(b.slots.length, 'voucher')} · issued {plural(b.batches, 'time')}</span>
                </div>
                {b.is_active && blocked && <p className="mt-2 text-xs text-amber-300">Switch its campaigns back on to issue it.</p>}
                <div className="mt-auto flex flex-wrap gap-2 pt-4">
                  <button type="button" className={quietButton} onClick={() => onIssue(b.id)} disabled={!b.is_active || blocked} aria-label={`Issue ${b.title}`}><Send className="h-4 w-4" aria-hidden="true" />Issue booklet</button>
                  <button type="button" className={quietButton} onClick={() => setEditing(b)} aria-label={`Edit ${b.title}`}><Pencil className="h-4 w-4" aria-hidden="true" />Edit</button>
                  {b.batches === 0 && <button type="button" className={dangerButton} onClick={() => setDeleting(b)} aria-label={`Delete ${b.title}`}><Trash2 className="h-4 w-4" aria-hidden="true" />Delete</button>}
                </div>
              </li>
            )
          })}
        </ul>
      )}
      {deleting && (
        <ConfirmDialog title={`Delete ${deleting.title}?`} confirmLabel="Delete booklet" onClose={() => setDeleting(null)}
          onConfirm={async () => { await api(`booklets/${deleting.id}`, 'DELETE'); toast.success('Booklet deleted'); await reload() }}>
          <p>It has never been issued. Its campaigns stay. This cannot be undone.</p>
        </ConfirmDialog>
      )}
    </div>
  )
}
