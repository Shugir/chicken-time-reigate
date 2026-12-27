'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { X } from 'lucide-react'
import { Alert, ConfirmDialog, messageOf, Notice, request, Skeleton, TabList, ukDay } from '@/components/admin/vouchers/shared'
import { ActivityTab, OrdersTab } from './HistoryTabs'
import { LoyaltyTab } from './LoyaltyTab'
import { CustomerBadges, type CustomerDetail, type RunChange } from './parts'
import { ProfileTab } from './ProfileTab'
import { VouchersTab } from './VouchersTab'

const TABS = [
  { id: 'profile', label: 'Profile', Tab: ProfileTab },
  { id: 'loyalty', label: 'Loyalty', Tab: LoyaltyTab },
  { id: 'vouchers', label: 'Vouchers', Tab: VouchersTab },
  { id: 'orders', label: 'Orders', Tab: OrdersTab },
  { id: 'activity', label: 'Activity', Tab: ActivityTab },
] as const
type TabId = (typeof TABS)[number]['id']

/** One customer, in a panel over the list. A native dialog: the browser keeps focus inside and gives it back on closing. */
export function CustomerPanel({ id, onClose, onChanged }: { id: string; onClose: () => void; onChanged: () => Promise<void> }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [tab, setTab] = useState<TabId>('profile')
  const [data, setData] = useState<CustomerDetail | null>(null)
  const [error, setError] = useState('')
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)
  const [discarding, setDiscarding] = useState(false)

  const load = useCallback(async () => {
    try {
      setData(await request<CustomerDetail>(`/api/admin/customers/${id}`))
      setError('')
    } catch (err) {
      setError(messageOf(err))
    }
  }, [id])
  useEffect(() => {
    dialog.current?.showModal()
    // eslint-disable-next-line react-hooks/set-state-in-effect -- first load; state is set after the request
    void load()
  }, [load])

  const run: RunChange = async (change, done) => {
    setMessage(null)
    try {
      await change()
      setMessage({ ok: true, text: done })
      return true
    } catch (err) {
      setMessage({ ok: false, text: messageOf(err) })
      return false
    } finally {
      // After a refusal too: it usually means the account has changed since it was opened.
      await Promise.all([load(), onChanged()])
    }
  }

  /** Forms mark themselves while they hold something unsaved. */
  const unsaved = () => !!dialog.current?.querySelector('[data-unsaved="true"]')
  const close = () => { if (unsaved()) setDiscarding(true); else dialog.current?.close() }

  const customer = data?.customer
  return (
    <dialog ref={dialog} aria-labelledby="customer-title"
      // React also passes on the close of a confirmation inside the panel.
      onClose={(e) => { if (e.target === dialog.current) onClose() }}
      onCancel={(e) => { if (e.target === dialog.current && unsaved()) { e.preventDefault(); setDiscarding(true) } }}
      onClick={(e) => { if (e.target === dialog.current) close() }}
      className="m-0 ml-auto h-dvh max-h-none w-full max-w-none overflow-hidden border-white/10 bg-[#171515] p-0 text-white backdrop:bg-black/70 sm:max-w-xl sm:border-l">
      <div className="flex h-full flex-col">
        <header className="flex items-start justify-between gap-3 border-b border-white/8 px-4 py-4 sm:px-5">
          <div className="min-w-0">
            <h2 id="customer-title" className="break-words font-heading text-lg font-bold">{customer ? customer.full_name || 'No name' : 'Customer'}</h2>
            {customer && (
              <>
                <p className="text-sm text-zinc-400 [overflow-wrap:anywhere]">{customer.email ?? 'No email'}</p>
                <p className="text-xs tabular-nums text-zinc-400">Joined {ukDay(customer.joined_at)}</p>
                <p className="mt-2 flex flex-wrap gap-1.5"><CustomerBadges customer={customer} /></p>
              </>
            )}
          </div>
          <button type="button" onClick={close} aria-label="Close customer" className="grid h-11 w-11 shrink-0 place-items-center rounded-lg text-zinc-300 hover:bg-white/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-red">
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </header>

        {data && <div className="border-b border-white/8 px-4 py-3 sm:px-5"><TabList label="Customer" prefix="customer" tabs={TABS} value={tab} onChange={(next) => { setTab(next); setMessage(null) }} /></div>}

        {/* Outside the scrolling part, so it is seen from wherever the button was. */}
        <div aria-live="polite" className="px-4 sm:px-5">
          {message && <div className="pt-4">{message.ok ? <p className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200">{message.text}</p> : <Alert>{message.text}</Alert>}</div>}
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto overscroll-contain px-4 py-4 sm:px-5">
          {error && <Alert>{error} <button type="button" className="min-h-11 font-bold text-white underline" onClick={() => void load()}>Try again</button></Alert>}
          {!data ? !error && <Skeleton /> : (
            <>
              {data.locked && <Notice>{data.locked}. You can look, but not make changes.</Notice>}
              {/* All kept mounted, so switching tabs does not lose what was typed. */}
              {TABS.map(({ id: name, Tab }) => (
                <div key={name} role="tabpanel" id={`customer-panel-${name}`} aria-labelledby={`customer-tab-${name}`} hidden={tab !== name} className="space-y-4">
                  <Tab data={data} run={run} />
                </div>
              ))}
            </>
          )}
        </div>
      </div>
      {discarding && (
        <ConfirmDialog title="Close without saving?" confirmLabel="Discard changes" onClose={() => setDiscarding(false)} onConfirm={async () => dialog.current?.close()}>
          <p>What you typed for this customer has not been saved.</p>
        </ConfirmDialog>
      )}
    </dialog>
  )
}
