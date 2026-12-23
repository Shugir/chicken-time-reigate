'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import toast from 'react-hot-toast'
import type { Booklet } from '@/lib/vouchers/booklet'
import type { Campaign } from '@/lib/vouchers/campaign'
import type { BatchSummary, IssueRequest } from '@/lib/vouchers/issuing'
import { BatchHistory } from './BatchHistory'
import { IssueWizard } from './IssueWizard'
import { api, messageOf } from './shared'

export interface Sending { batchId: string; name: string; sent: number; failed: number }
/** What an "Issue" button chose. A new request starts the form again. */
export interface IssueFor { source: IssueRequest['source']; request: number }
interface SendAnswer { run: string; taken: number; sent: number; failed: number; dryRun: boolean; batch: BatchSummary }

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
  const [notice, setNotice] = useState('')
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

  /** One pass over the batch, a few emails per request, until nothing is left to try. */
  async function send(batch: BatchSummary) {
    const total: Sending = { batchId: batch.id, name: batch.batch_name, sent: 0, failed: 0 }
    setSending({ ...total })
    setNotice('')
    try {
      let run: string | undefined
      while (!gone.current) {
        const answer = await api<SendAnswer>(`batches/${batch.id}/send`, 'POST', { run })
        run = answer.run
        total.sent += answer.sent
        total.failed += answer.failed
        replace(answer.batch)
        setSending({ ...total })
        if (answer.dryRun) {
          setNotice('Email is not set up on this server, so nothing was sent. The vouchers are in the customers’ wallets and the emails stay unsent.')
          return
        }
        if (answer.taken === 0) {
          if (total.sent) toast.success(`${total.sent.toLocaleString('en-GB')} sent`)
          if (total.failed) setNotice(`${total.failed.toLocaleString('en-GB')} could not be sent. Use “Resume emails” to try them again.`)
          else if (!total.sent) setNotice('Nothing can be sent right now. Customers who opted out and vouchers that are revoked, used or expired are skipped, and an email with no answer from the mail service is retried after 5 minutes.')
          return
        }
      }
    } catch (err) {
      setNotice(`Sending stopped: ${messageOf(err)} Nobody is emailed twice, so it is safe to resume.`)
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
