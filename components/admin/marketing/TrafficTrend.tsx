import Link from 'next/link'
import { trafficTrend, type TrafficDay, type TrendMode } from '@/lib/marketing/overview'

const MODES: { id: TrendMode; label: string; range: string }[] = [
  { id: 'day', label: 'Daily', range: 'last 30 days' },
  { id: 'week', label: 'Weekly', range: 'last 12 weeks' },
  { id: 'month', label: 'Monthly', range: 'last 12 months' },
]
const int = (n: number) => n.toLocaleString('en-GB')

/** Visitors over time: one bar per day, week or month, with the exact figures on hover and in a table. */
export function TrafficTrend({ days, mode, today }: { days: TrafficDay[]; mode: TrendMode; today: string }) {
  const rows = trafficTrend(days, mode, today)
  const top = Math.max(1, ...rows.map((r) => r.visitors))
  const current = MODES.find((m) => m.id === mode)!

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-zinc-400">Visitors, {current.range}. Highest: <span className="tabular-nums text-white">{int(Math.max(...rows.map((r) => r.visitors)))}</span></p>
        <nav aria-label="Trend period" className="flex gap-1 rounded-xl border border-zinc-800 p-1">
          {MODES.map((m) => (
            <Link key={m.id} href={`?trend=${m.id}`} scroll={false} aria-current={m.id === mode ? 'true' : undefined}
              className={`inline-flex min-h-11 items-center rounded-lg px-3 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-red ${m.id === mode ? 'bg-zinc-800 text-white' : 'text-zinc-400 hover:text-white'}`}>
              {m.label}
            </Link>
          ))}
        </nav>
      </div>

      <div className="flex h-40 items-end gap-0.5 border-b border-zinc-700" aria-hidden="true">
        {rows.map((r, i) => (
          <div key={r.key} className="group relative flex h-full min-w-0 flex-1 items-end justify-center">
            <div className="w-full max-w-6 rounded-t bg-brand-red transition-opacity group-hover:opacity-75" style={{ height: r.visitors ? `max(3px, ${(r.visitors / top) * 100}%)` : 0 }} />
            <div className={`pointer-events-none absolute top-0 z-10 hidden whitespace-nowrap rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-xs text-zinc-300 group-hover:block ${i < rows.length / 2 ? 'left-0' : 'right-0'}`}>
              <p className="font-semibold text-white">{r.label}</p>
              <p className="tabular-nums">{int(r.visitors)} visitors · {int(r.sessions)} sessions · {int(r.views)} page views</p>
            </div>
          </div>
        ))}
      </div>
      <div className="flex justify-between text-xs tabular-nums text-zinc-400" aria-hidden="true">
        <span>{rows[0].label}</span><span>{rows[rows.length - 1].label}</span>
      </div>

      <details>
        <summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold text-zinc-300 hover:text-white">Show as a table</summary>
        <div className="max-h-80 overflow-auto">
          <table className="w-full text-sm tabular-nums">
            <thead className="text-left text-xs text-zinc-400">
              <tr><th scope="col" className="py-2 font-semibold">Period</th>{['Visitors', 'Sessions', 'Page views'].map((h) => <th key={h} scope="col" className="py-2 pl-2 text-right font-semibold">{h}</th>)}</tr>
            </thead>
            <tbody className="divide-y divide-zinc-800 text-zinc-200">
              {[...rows].reverse().map((r) => (
                <tr key={r.key}><th scope="row" className="py-2 text-left font-normal">{r.label}</th>{[r.visitors, r.sessions, r.views].map((n, i) => <td key={i} className="py-2 pl-2 text-right">{int(n)}</td>)}</tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  )
}
