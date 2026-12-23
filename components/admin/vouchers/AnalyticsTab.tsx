'use client'

import { useEffect, useState, type ReactNode } from 'react'
import { RANGES, type AnalyticsReport, type Performance, type RangeId } from '@/lib/vouchers/analytics'
import { pounds } from '@/lib/vouchers/campaign'
import { Alert, api, Empty, messageOf, plural, Segmented, Skeleton } from './shared'

const count = (n: number) => n.toLocaleString('en-GB')
const money = (pence: number) => (pence / 100).toLocaleString('en-GB', { style: 'currency', currency: 'GBP' })
const percent = (n: number | null) => (n === null ? '–' : `${n}%`)
const times = (n: number | null) => (n === null ? '–' : `${n.toFixed(1)}×`)

export function AnalyticsTab({ active }: { active: boolean }) {
  const [range, setRange] = useState<RangeId>('30d')
  const [answer, setAnswer] = useState<{ range: RangeId; attempt: number; report?: AnalyticsReport; error?: string } | null>(null)
  const [attempt, setAttempt] = useState(0)

  // Read again each time the tab is opened: redemptions happen all day.
  useEffect(() => {
    if (!active) return
    let stale = false
    api<AnalyticsReport>(`analytics?range=${range}`)
      .then((report) => { if (!stale) setAnswer({ range, attempt, report }) })
      .catch((err) => { if (!stale) setAnswer({ range, attempt, error: messageOf(err) }) })
    return () => { stale = true }
  }, [active, range, attempt])

  const current = answer?.range === range ? answer : null
  const report = current?.report
  return (
    <section aria-labelledby="analytics-title" className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="analytics-title" className="text-lg font-bold">Analytics and ROI</h2>
        <Segmented label="Period" options={RANGES} value={range} onChange={setRange} />
      </div>
      {current?.error && <Alert>{current.error} <button type="button" className="ml-1 min-h-6 font-semibold underline" onClick={() => setAttempt((n) => n + 1)}>Try again</button></Alert>}
      {!report ? !current?.error && <Skeleton /> : (
        <>
          <dl className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2 xl:grid-cols-4">
            <Kpi label="Codes Issued" value={count(report.total.issued)} note="In this period" />
            <Kpi label="Redeemed & Rate" value={count(report.total.redeemed)} note={`${percent(report.total.rate)} of the codes issued have been used`} />
            <Kpi label="Total Discount Cost" value={money(report.total.discount_pence)} note={report.total.redeemed ? `${money(Math.round(report.total.discount_pence / report.total.redeemed))} per redemption` : 'No redemptions yet'} />
            <Kpi label="Revenue Generated & ROI" value={money(report.total.revenue_pence)} note={report.total.roi === null ? 'No discount given yet' : `${times(report.total.roi)} the discount given`} />
          </dl>

          <Block title="Channels"><PerformanceTable caption="Performance by channel" first="Channel" rows={report.channels.map((c) => ({ ...c, name: c.label }))} /></Block>

          <Block title="Average order value">
            <div className="grid gap-3 rounded-xl border border-white/8 bg-[#171515] p-4 sm:grid-cols-3 sm:p-5">
              <Aov label="Orders with a voucher" pence={report.aov.voucher} orders={report.aov.voucherOrders} />
              <Aov label="Regular orders" pence={report.aov.regular} orders={report.aov.regularOrders} />
              <div>
                <p className="text-sm text-zinc-400">Difference</p>
                <p className="mt-1 text-2xl font-black tabular-nums">{report.aov.upliftPercent === null ? '–' : `${report.aov.upliftPercent > 0 ? '+' : ''}${report.aov.upliftPercent}%`}</p>
                <p className="mt-0.5 text-xs text-zinc-400">{report.aov.upliftPercent === null ? 'Needs orders of both kinds' : 'Voucher orders compared with regular ones'}</p>
              </div>
            </div>
          </Block>

          <Block title="Top campaigns and booklets">
            {report.top.length === 0 ? <Empty>No vouchers were issued or used in this period.</Empty>
              : <PerformanceTable caption="Top campaigns and booklets" first="Offer" rows={report.top.map((t) => ({ ...t, note: t.is_booklet ? 'Booklet' : 'Campaign' }))} />}
          </Block>
          <p className="max-w-prose text-xs text-zinc-400">
            Counts paid orders only, by the day they were placed, after the discount and any refund. Orders still waiting to be accepted and vouchers given back are left out. “Single / segment email” and “Booklet email” include vouchers added to a wallet without an email.
          </p>
        </>
      )}
    </section>
  )
}

const Block = ({ title, children }: { title: string; children: ReactNode }) => (
  <div className="space-y-2"><h3 className="font-bold">{title}</h3>{children}</div>
)
const Kpi = ({ label, value, note }: { label: string; value: string; note: string }) => (
  <div className="rounded-xl border border-white/8 bg-[#171515] p-4">
    <dt className="text-sm text-zinc-400">{label}</dt>
    <dd className="mt-1 break-words text-2xl font-black tabular-nums">{value}</dd>
    <dd className="mt-0.5 text-xs tabular-nums text-zinc-400">{note}</dd>
  </div>
)
const Aov = ({ label, pence, orders }: { label: string; pence: number | null; orders: number }) => (
  <div>
    <p className="text-sm text-zinc-400">{label}</p>
    <p className="mt-1 text-2xl font-black tabular-nums">{pence === null ? '–' : pounds(pence)}</p>
    <p className="mt-0.5 text-xs tabular-nums text-zinc-400">{plural(orders, 'order')}</p>
  </div>
)

function PerformanceTable({ caption, first, rows }: { caption: string; first: string; rows: (Performance & { id: string; name: string; note?: string })[] }) {
  const head = 'px-3 py-3 text-right font-semibold'
  const cell = 'whitespace-nowrap px-3 py-3 text-right tabular-nums'
  return (
    // Scrolls inside itself on a phone, by touch or by keyboard.
    <div tabIndex={0} role="group" aria-label={caption} className="overflow-x-auto rounded-xl border border-white/8 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-red">
      <table className="w-full text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead className="bg-white/[0.03] text-xs uppercase tracking-wide text-zinc-400">
          <tr><th scope="col" className="px-4 py-3 text-left font-semibold">{first}</th>{['Issued', 'Redeemed', 'Rate', 'Discount', 'Revenue', 'ROI'].map((h) => <th key={h} scope="col" className={head}>{h}</th>)}</tr>
        </thead>
        <tbody className="divide-y divide-white/8">
          {rows.map((r) => (
            <tr key={r.id}>
              <th scope="row" className="min-w-40 px-4 py-3 text-left font-semibold">{r.name}{r.note && <span className="block text-xs font-normal text-zinc-400">{r.note}</span>}</th>
              <td className={cell}>{count(r.issued)}</td><td className={cell}>{count(r.redeemed)}</td><td className={cell}>{percent(r.rate)}</td>
              <td className={cell}>{money(r.discount_pence)}</td><td className={cell}>{money(r.revenue_pence)}</td><td className={cell}>{times(r.roi)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
