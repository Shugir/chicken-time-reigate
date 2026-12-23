'use client'

import { useEffect, useState } from 'react'
import toast from 'react-hot-toast'
import { Loader2, Trash2 } from 'lucide-react'
import { blockedMessage, deleteSummary, type DeleteKind, type DeletePreview, type DeleteResult } from '@/lib/vouchers/deletion'
import { Alert, api, ConfirmDialog, dangerButton, messageOf } from './shared'

/** What an owner or admin chose to delete. `ref` is the code of a voucher and the id of the rest. */
export interface Deleting { kind: DeleteKind; ref: string; name: string }

const PATH: Record<DeleteKind, string> = { voucher: '', batch: 'batches/', booklet: 'booklets/', campaign: 'campaigns/' }

export const DeleteButton = ({ name, onClick, disabled }: { name: string; onClick: () => void; disabled?: boolean }) => (
  <button type="button" className={dangerButton} onClick={onClick} disabled={disabled} aria-label={`Delete ${name}`}><Trash2 className="h-4 w-4" aria-hidden="true" />Delete</button>
)

/** Counts what would go before asking, so nobody confirms blind. */
export function DeleteDialog({ target: { kind, ref, name }, onDeleted, onClose }: { target: Deleting; onDeleted: () => void | Promise<void>; onClose: () => void }) {
  const [preview, setPreview] = useState<DeletePreview | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    let stale = false
    api<DeletePreview>(`delete-preview?kind=${kind}&ref=${ref}`)
      .then((p) => { if (!stale) setPreview(p) })
      .catch((err) => { if (!stale) setError(messageOf(err)) })
    return () => { stale = true }
  }, [kind, ref])

  return (
    <ConfirmDialog title={`Delete ${kind === 'voucher' ? name : `“${name}”`}?`} confirmLabel={`Delete ${kind}`} blocked={!preview || !!preview.blocked} onClose={onClose}
      onConfirm={async () => {
        const { archived } = await api<DeleteResult>(`${PATH[kind]}${ref}`, 'DELETE')
        toast.success(`${kind[0].toUpperCase()}${kind.slice(1)} deleted${archived ? '. Its order records are archived' : ''}`)
        await onDeleted()
      }}>
      {error ? <Alert>{error}</Alert>
        : !preview ? <p className="flex items-center gap-2" role="status"><Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />Checking what this would remove…</p>
          : preview.blocked ? <Alert>{blockedMessage(kind, preview.blocked)}</Alert>
            : deleteSummary(kind, preview).map((line) => <p key={line}>{line}</p>)}
    </ConfirmDialog>
  )
}
