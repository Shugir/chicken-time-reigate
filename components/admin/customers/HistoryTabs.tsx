'use client'

import Link from 'next/link'
import { usePermissions } from '@/components/admin/permissions-provider'
import { STATUS_BADGE } from '@/components/admin/receipts/utils'
import { quietButton, ukTime } from '@/components/admin/vouchers/shared'
import { describeAction, receiptsLink } from '@/lib/customers/console'
import { orderStatusLabel } from '@/lib/orders/workflow'
import { refundBadge } from '@/lib/refunds/refund-math'
import { pounds } from '@/lib/vouchers/campaign'
import { Card, MoreList, type TabProps } from './parts'

export function OrdersTab({ data }: TabProps) {
  const { can } = usePermissions()
  return (
    <Card title={`Order history (${data.customer.orders} completed or in progress, ${pounds(data.customer.spend_pence)} spent)`}>
      <MoreList items={data.orders} empty="No orders on this account. Orders placed as a guest are not linked to it.">
        {(o) => (
          <li key={o.id} className="space-y-2 py-3">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="flex flex-wrap items-center gap-2 text-sm font-bold tabular-nums">
                  #{o.short_ref}
                  <span className={`rounded-md px-2 py-0.5 text-[11px] font-semibold ${STATUS_BADGE[o.status] ?? 'bg-zinc-800 text-zinc-300'}`}>{orderStatusLabel(o.status)}</span>
                  {refundBadge(o) && <span className="rounded-md bg-amber-500/20 px-2 py-0.5 text-[11px] font-semibold text-amber-300">{refundBadge(o)}</span>}
                </p>
                <p className="mt-0.5 text-xs tabular-nums text-zinc-400">{ukTime(o.created_at)} · {o.order_type === 'pickup' ? 'Collection' : 'Delivery'}</p>
              </div>
              <span className="shrink-0 text-sm font-bold tabular-nums">£{Number(o.total_amount).toFixed(2)}</span>
            </div>
            <div className="flex flex-wrap gap-2">
              {can('Receipts') && <Link href={receiptsLink(o)} className={quietButton} aria-label={`Receipt for order ${o.short_ref}`}>Receipt</Link>}
              {can('Refunds') && o.refundable && <Link href={`/admin/refunds?q=${o.short_ref}`} className={quietButton} aria-label={`Refunds for order ${o.short_ref}`}>Refunds</Link>}
            </div>
          </li>
        )}
      </MoreList>
    </Card>
  )
}

export function ActivityTab({ data }: TabProps) {
  return (
    <Card title="What staff have changed">
      <MoreList items={data.actions} empty="Nothing yet. Changes made here are listed with who made them and when.">
        {(a) => (
          <li key={a.id} className="py-2.5 text-sm">
            <p className="text-zinc-200 [overflow-wrap:anywhere]">{describeAction(a.action, a.detail, data.tiers)}</p>
            <p className="text-xs tabular-nums text-zinc-400 [overflow-wrap:anywhere]">{ukTime(a.created_at)} by {a.actor_email}</p>
          </li>
        )}
      </MoreList>
      <p className="text-xs text-zinc-400">Vouchers are recorded on the Vouchers page, with who issued them.</p>
    </Card>
  )
}
