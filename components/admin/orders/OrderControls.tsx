'use client'

import { useEffect, useId, useRef, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { ReinstateVoucherCheckbox } from '@/components/vouchers/ReinstateVoucherCheckbox'
import type { AdminReceiptOrder } from '@/components/admin/receipts/types'
import { workflowActions, type WorkflowAction } from '@/lib/orders/workflow'

export type ManagedOrder = AdminReceiptOrder & { has_voucher?: boolean }
export interface AssignableDriver { id: string; name: string; status: string | null }
export type StepExtras = { driver_id?: string; reinstate_voucher?: boolean }

const BUTTON = 'min-h-11 inline-flex items-center justify-center gap-1.5 rounded-lg px-4 text-xs font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-red disabled:opacity-40 disabled:cursor-not-allowed'
const PRIMARY = `${BUTTON} bg-brand-red text-white hover:bg-red-600`
const QUIET = `${BUTTON} border border-zinc-700 bg-zinc-900 text-zinc-300 hover:bg-zinc-800 hover:text-white`

/** The next steps for one order. Rendered only for staff who may manage orders. */
export function OrderControls({ order, drivers, busy, onStep, onCancel }: {
  order: ManagedOrder
  drivers: AssignableDriver[]
  busy: boolean
  onStep: (action: WorkflowAction, extras?: StepExtras) => void
  onCancel: () => void
}) {
  const selectId = useId()
  const [choice, setChoice] = useState('')
  const actions = workflowActions(order)
  if (actions.length === 0) return <p className="text-xs text-zinc-500">No more steps for this order.</p>

  const out = order.status === 'dispatched'
  // The current driver is not a choice: only a different one changes anything.
  const choices = drivers.filter((d) => !out || d.id !== order.driver_id)
  const chosen = choices.some((d) => d.id === choice) ? choice : ''
  const ref = order.id.slice(-6).toUpperCase()

  return (
    <div role="group" aria-label={`Manage order #${ref}`} className="flex flex-wrap items-center gap-2">
      {actions.includes('accept') && (
        <button type="button" disabled={busy} onClick={() => onStep('accept')} className={PRIMARY}>Accept &amp; charge</button>
      )}
      {actions.includes('ready') && (
        <button type="button" disabled={busy} onClick={() => onStep('ready')} className={PRIMARY}>Mark ready</button>
      )}
      {actions.includes('complete') && (
        <button type="button" disabled={busy} onClick={() => onStep('complete')} className={PRIMARY}>
          {order.order_type === 'pickup' ? 'Mark collected' : 'Mark delivered'}
        </button>
      )}
      {actions.includes('assign') && (
        <div className="flex min-w-0 flex-1 basis-60 gap-2">
          <label htmlFor={selectId} className="sr-only">{out ? 'Change driver' : 'Driver'} for order #{ref}</label>
          <select
            id={selectId}
            value={chosen}
            disabled={busy}
            onChange={(e) => setChoice(e.target.value)}
            className="min-h-11 min-w-0 flex-1 rounded-lg border border-zinc-700 bg-zinc-800 px-3 text-xs text-white focus:outline-none focus:ring-2 focus:ring-brand-red disabled:opacity-40"
          >
            <option value="">{choices.length === 0 ? 'No other active drivers' : out ? 'Change driver…' : 'Choose a driver…'}</option>
            {choices.map((d) => (
              <option key={d.id} value={d.id}>{d.name}{d.status === 'on_delivery' ? ' (on delivery)' : ''}</option>
            ))}
          </select>
          <button type="button" disabled={busy || !chosen} onClick={() => onStep('assign', { driver_id: chosen })} className={out ? QUIET : PRIMARY}>
            {out ? 'Reassign' : 'Send out'}
          </button>
        </div>
      )}
      <button type="button" disabled={busy} onClick={onCancel} className={QUIET}>
        {order.status === 'pending_approval' ? 'Reject' : 'Cancel order'}
      </button>
      {busy && <Loader2 className="h-4 w-4 animate-spin text-zinc-500" aria-label="Updating" />}
    </div>
  )
}

/** Confirms cancelling an order, and says plainly what happens to the money. */
export function CancelOrderDialog({ order, onKeep, onConfirm }: {
  order: ManagedOrder
  onKeep: () => void
  onConfirm: (extras: StepExtras) => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const [reinstate, setReinstate] = useState(true)
  useEffect(() => { ref.current?.showModal() }, [])
  const incoming = order.status === 'pending_approval'

  return (
    <dialog
      ref={ref}
      onClose={onKeep}
      aria-labelledby="cancel-order-title"
      className="m-auto w-[calc(100%-2rem)] max-w-sm rounded-2xl border border-white/10 bg-zinc-900 p-6 text-left shadow-2xl backdrop:bg-black/70"
    >
      <h2 id="cancel-order-title" className="text-base font-bold text-white">
        {incoming ? 'Reject' : 'Cancel'} order #{order.id.slice(-6).toUpperCase()}?
      </h2>
      <p className="mb-5 mt-2 text-sm text-zinc-400">
        {incoming
          ? 'The hold on the customer’s card is released and they are not charged.'
          : 'The customer has already been charged and this does not refund them. To give the money back, issue a refund in Refunds.'}
      </p>
      {order.has_voucher && <ReinstateVoucherCheckbox checked={reinstate} onChange={setReinstate} />}
      <div className="flex gap-3">
        <button type="button" autoFocus onClick={onKeep} className={`${QUIET} flex-1`}>Keep order</button>
        <button
          type="button"
          onClick={() => onConfirm(order.has_voucher ? { reinstate_voucher: reinstate } : {})}
          className={`${PRIMARY} flex-1`}
        >
          {incoming ? 'Reject order' : 'Cancel order'}
        </button>
      </div>
    </dialog>
  )
}
