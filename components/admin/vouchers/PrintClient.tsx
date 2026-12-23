'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { ArrowLeft, Loader2, Printer } from 'lucide-react'
import type { PrintJob } from '@/lib/vouchers/print'
import { Alert, api, messageOf, Notice, plural, primaryButton, quietButton, Segmented, Skeleton } from './shared'
import { VoucherPages, type PaperLayout } from './VoucherSheet'

const LAYOUTS: { id: PaperLayout; label: string }[] = [
  { id: 'a5', label: 'A5 Portrait (1-Up)' },
  { id: 'a4', label: 'A4 Landscape (2-Up)' },
]

export function PrintClient({ batchId }: { batchId: string }) {
  const [job, setJob] = useState<PrintJob | null>(null)
  const [error, setError] = useState('')
  const [layout, setLayout] = useState<PaperLayout>('a5')

  useEffect(() => {
    api<PrintJob>(`batches/${encodeURIComponent(batchId)}/print`).then(setJob).catch((err) => setError(messageOf(err)))
  }, [batchId])

  const pages = job ? Math.ceil(job.sheets.length / (layout === 'a4' ? 2 : 1)) : 0
  return (
    <div className="space-y-5 px-4 py-6 sm:px-8">
      <div className="space-y-4 print:hidden">
        <Link href="/admin/vouchers?tab=issue" className={quietButton}><ArrowLeft className="h-4 w-4" aria-hidden="true" />All batches</Link>
        <h1 className="break-words font-heading text-2xl font-black">Print {job?.name ?? 'vouchers'}</h1>
        {error && <Alert>{error}</Alert>}
        <div role="toolbar" aria-label="Print options" className="flex flex-wrap items-center gap-3">
          <Segmented label="Paper" options={LAYOUTS} value={layout} onChange={setLayout} />
          <button type="button" className={primaryButton} onClick={() => window.print()} disabled={!pages}>
            {!job && !error ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Printer className="h-4 w-4" aria-hidden="true" />}Print / Save PDF
          </button>
          {job && <p aria-live="polite" className="text-sm tabular-nums text-zinc-300">{plural(pages, `${layout.toUpperCase()} page`)}</p>}
        </div>
        <p className="max-w-prose text-sm text-zinc-400">In the print window choose {layout === 'a4' ? 'A4 landscape' : 'A5 portrait'}, 100% scale and no margins. If the colours are missing, turn on background graphics.</p>
        {job && job.leftOut > 0 && <Notice>{plural(job.leftOut, 'code is', 'codes are')} not printed, because {job.leftOut === 1 ? 'it is' : 'they are'} used, claimed, expired or switched off.</Notice>}
        {job && pages === 0 && <Alert>None of the codes in this batch can be used any more, so there is nothing to print.</Alert>}
      </div>
      {!job ? !error && <Skeleton /> : <div className="voucher-print"><VoucherPages sheets={job.sheets} layout={layout} shop={job.shop} /></div>}
    </div>
  )
}
