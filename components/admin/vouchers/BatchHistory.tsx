'use client'

import { useState } from 'react'
import Link from 'next/link'
import toast from 'react-hot-toast'
import { Ban, Download, Loader2, MailCheck, Printer } from 'lucide-react'
import type { BatchSummary } from '@/lib/vouchers/issuing'
import { isPrintable } from '@/lib/vouchers/print'
import { DeleteButton, DeleteDialog, type Deleting } from './DeleteDialog'
import type { Sending } from './IssueTab'
import { Alert, api, ConfirmDialog, dangerButton, Empty, Notice, plural, quietButton, Skeleton, ukDay } from './shared'

const MODES: Record<BatchSummary['issuance_mode'], string> = {
  signup_auto: 'Welcome offer', single_customer: 'One customer', bulk_segment: 'Customer group', anonymous_print: 'Print',
}

function emailText(b: BatchSummary): string {
  return [
    b.emails_sent && `${b.emails_sent.toLocaleString('en-GB')} sent`,
    b.emails_unsent && `${b.emails_unsent.toLocaleString('en-GB')} unsent`,
    b.emails_failed && `${b.emails_failed.toLocaleString('en-GB')} failed`,
    b.emails_unconfirmed && `${b.emails_unconfirmed.toLocaleString('en-GB')} unconfirmed`,
  ].filter(Boolean).join(', ')
}

export function BatchHistory({ batches, error, notice, sending, reload, onSend, onChanged, canDelete, onDeleted }: {
  batches: BatchSummary[] | null
  error: string
  notice: { ok: boolean; text: string } | null
  sending: Sending | null
  reload: () => Promise<void>
  onSend: (batch: BatchSummary) => void
  onChanged: (batch: BatchSummary) => void
  canDelete: boolean
  onDeleted: () => Promise<void>
}) {
  const [revoking, setRevoking] = useState<BatchSummary | null>(null)
  const [deleting, setDeleting] = useState<Deleting | null>(null)
  const cell = 'md:px-3 md:py-3 md:align-top'

  return (
    <section aria-labelledby="batches-title" className="space-y-3">
      <h2 id="batches-title" className="text-lg font-bold">Batches</h2>
      <div aria-live="polite" className="space-y-3 empty:hidden">
        {sending && (
          <p className="flex items-center gap-2 rounded-lg border border-white/10 bg-zinc-900 px-4 py-3 text-sm tabular-nums">
            <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />
            <span className="min-w-0 break-words">Emailing “{sending.name}”: {sending.sent.toLocaleString('en-GB')} sent{sending.failed > 0 && `, ${sending.failed} failed`}. Keep this page open.</span>
          </p>
        )}
        {notice && !sending && (notice.ok ? <Notice>{notice.text}</Notice> : <Alert>{notice.text}</Alert>)}
      </div>
      {error && <Alert>{error} <button type="button" className="ml-1 min-h-6 font-semibold underline" onClick={() => void reload()}>Try again</button></Alert>}

      {!batches ? !error && <Skeleton /> : batches.length === 0 ? <Empty>No vouchers have been issued yet.</Empty> : (
        <div className="overflow-hidden rounded-xl border border-white/8">
          <table className="w-full text-sm">
            <thead className="hidden bg-white/[0.03] text-left text-xs uppercase tracking-wide text-zinc-400 md:table-header-group">
              <tr>
                <th className="px-4 py-3 font-semibold">Batch</th><th className="px-3 py-3 font-semibold">Type</th>
                <th className="px-3 py-3 text-right font-semibold">Issued</th><th className="px-3 py-3 text-right font-semibold">Redeemed</th>
                <th className="px-4 py-3 font-semibold"><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/8">
              {batches.map((b) => {
                const live = b.issued - b.revoked
                const canSend = b.issuance_mode !== 'signup_auto' && live > 0 && b.emails_unsent + b.emails_failed + b.emails_unconfirmed > 0
                return (
                  <tr key={b.id} className="grid grid-cols-2 gap-x-3 gap-y-1 px-4 py-4 md:table-row md:p-0">
                    <td className="col-span-2 min-w-0 md:px-4 md:py-3 md:align-top">
                      <strong className="break-words">{b.batch_name}</strong>
                      <span className="block break-words text-xs text-zinc-400">{b.booklet_id && 'Booklet: '}{b.offer_name} · {ukDay(b.created_at)}</span>
                      {emailText(b) && <span className="mt-0.5 block text-xs tabular-nums text-zinc-400">Emails: {emailText(b)}</span>}
                      {b.revoked > 0 && <span className="mt-0.5 block text-xs font-semibold tabular-nums text-red-300">{live === 0 ? 'All revoked' : `${b.revoked.toLocaleString('en-GB')} revoked`}</span>}
                    </td>
                    <td className={`col-span-2 text-zinc-300 md:whitespace-nowrap ${cell}`}>{MODES[b.issuance_mode]}</td>
                    <td className={`tabular-nums md:text-right ${cell}`}><span className="text-zinc-400 md:hidden">Issued </span>{b.issued.toLocaleString('en-GB')}</td>
                    <td className={`tabular-nums md:text-right ${cell}`}><span className="text-zinc-400 md:hidden">Redeemed </span>{b.redeemed.toLocaleString('en-GB')}</td>
                    <td className="col-span-2 pt-2 md:px-4 md:py-2.5">
                      <div className="flex flex-wrap gap-2 md:justify-end">
                        {canSend && <button type="button" className={quietButton} disabled={!!sending} onClick={() => onSend(b)} aria-label={`Resume emails for ${b.batch_name}`}><MailCheck className="h-4 w-4" aria-hidden="true" />Resume emails</button>}
                        {isPrintable(b) && <Link className={quietButton} href={`/admin/vouchers/print/${b.id}`} prefetch={false} aria-label={`Print ${b.batch_name} on A5 or A4`}><Printer className="h-4 w-4" aria-hidden="true" />Print A5 / A4</Link>}
                        {b.issued > 0 && <a className={quietButton} href={`/api/admin/vouchers/batches/${b.id}/export`} download aria-label={`Export ${b.batch_name} as CSV`}><Download className="h-4 w-4" aria-hidden="true" />Export CSV</a>}
                        {live > 0 && <button type="button" className={dangerButton} onClick={() => setRevoking(b)} aria-label={`Revoke ${b.batch_name}`}><Ban className="h-4 w-4" aria-hidden="true" />Revoke</button>}
                        {canDelete && <DeleteButton name={b.batch_name} disabled={sending?.batchId === b.id} onClick={() => setDeleting({ kind: 'batch', ref: b.id, name: b.batch_name })} />}
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      {revoking && (
        <ConfirmDialog title={`Revoke “${revoking.batch_name}”?`} confirmLabel="Revoke entire batch" onClose={() => setRevoking(null)}
          onConfirm={async () => {
            const { revoked, batch } = await api<{ revoked: number; batch: BatchSummary }>(`batches/${revoking.id}/revoke`, 'POST')
            onChanged(batch)
            toast.success(`${plural(revoked, 'code')} revoked`)
          }}>
          <p>{plural(revoking.issued - revoking.revoked, 'code')} will stop working straight away, including any already printed or emailed. This cannot be undone.</p>
          <p>Orders already placed keep their discount.</p>
        </ConfirmDialog>
      )}
      {deleting && <DeleteDialog target={deleting} onDeleted={onDeleted} onClose={() => setDeleting(null)} />}
    </section>
  )
}
