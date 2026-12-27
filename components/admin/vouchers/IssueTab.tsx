'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import toast from 'react-hot-toast'
import type { Booklet } from '@/lib/vouchers/booklet'
import type { Campaign } from '@/lib/vouchers/campaign'
import type { BatchSummary, IssueRequest } from '@/lib/vouchers/issuing'
import { BatchHistory } from './BatchHistory'
import { IssueWizard } from './IssueWizard'
import { sendBatch } from './send-batch'
import { api, messageOf } from './shared'

export interface Sending { batchId: string; name: string; sent: number; failed: number }
/** What an "Issue" button chose. A new request starts the form again. */
export interface IssueFor { source: IssueRequest['source']; request: number }

export function IssueTab({ campaigns, booklets, issueFor, onIssued, canDelete, deletions, onDeleted }: {
  campaigns: Campaign[] | null
  booklets: Booklet[] | null
  issueFor: IssueFor
  onIssued: () => Promise<void>
  canDelete: boolean
  /** Goes up when anything is deleted on any tab, which can take batches with it. */
  deletions: number
  onDeleted: () => Promise<void>
}) {
  const [batches, setBatches] = useState<BatchSummary[] | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null)
  const [sending, setSending] = useState<Sending | null>(null)
  const gone = useRef(false)

  const load = useCallback(async () => {
    try {
      setBatches((await api<{ batches: BatchSummary[] }>('batches')).batches)
      setError('')
    } catch (err) {
      setError(messageOf(err))
    }
  }, [])
  useEffect(() => {
    gone.current = false
    // eslint-disable-next-line react-hooks/set-state-in-effect -- first load; state is set after the request
    void load()
    return () => { gone.current = true }
  }, [load, deletions])

  const replace = (batch: BatchSummary) => setBatches((all) => all?.map((b) => (b.id === batch.id ? batch : b)) ?? null)

  async function send(batch: BatchSummary) {
    const about = { batchId: batch.id, name: batch.batch_name }
    setSending({ ...about, sent: 0, failed: 0 })
    setNotice(null)
    // Said twice: a message that pops up now, and one that stays by the batch list.
    const tell = (ok: boolean, text: string) => { setNotice({ ok, text }); if (ok) toast.success(text); else toast.error(text) }
    try {
      const outcome = await sendBatch(batch.id, (totals, latest) => {
        replace(latest)
        setSending({ ...about, ...totals })
        return !gone.current
      })
      if (outcome) tell(outcome.ok, outcome.text)
    } catch (err) {
      tell(false, `Sending stopped: ${messageOf(err)} Nobody is emailed twice, so it is safe to resume.`)
      void load()
    } finally {
      setSending(null)
    }
  }

  async function issued(batch: BatchSummary) {
    setBatches((all) => [batch, ...(all ?? []).filter((b) => b.id !== batch.id)])
    void onIssued()
    if (batch.emails_unsent > 0) await send(batch)
  }

  return (
    <div className="space-y-8">
      <IssueWizard key={issueFor.request} campaigns={campaigns} booklets={booklets} startWith={issueFor.source} onIssued={(batch) => void issued(batch)} busy={!!sending} />
      <BatchHistory batches={batches} error={error} notice={notice} sending={sending} reload={load} onSend={(batch) => void send(batch)} onChanged={replace}
        canDelete={canDelete} onDeleted={onDeleted} />
    </div>
  )
}
