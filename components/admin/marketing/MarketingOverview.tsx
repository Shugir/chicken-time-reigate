import type { ReactNode } from 'react'
import Link from 'next/link'
import { AlertTriangle, CheckCircle2, XCircle } from 'lucide-react'
import type { loadMarketingOverview, PeriodFigures } from '@/lib/marketing/overview-server'
import { readiness, type TrendMode } from '@/lib/marketing/overview'
import { collectVisibilityAudit } from '@/lib/marketing/visibility-audit-server'
import { GROUP_LABELS, type AuditGroup, type AuditStatus } from '@/lib/marketing/visibility-audit'
import { formatCell } from '@/lib/reports/doc'
import { londonTime, londonYmd, ukDate } from '@/lib/reports/periods'
import { TrafficTrend } from './TrafficTrend'

type Overview = Awaited<ReturnType<typeof loadMarketingOverview>>
const int = (n: number) => n.toLocaleString('en-GB')
const gbp = (pence: number) => formatCell(pence, 'money')
const PERIOD_LABELS: Record<PeriodFigures['id'], string> = { today: 'Today', week: 'This week', month: 'This month' }

const link = 'inline-flex min-h-11 items-center rounded-xl border border-white/10 px-4 text-sm font-semibold text-zinc-200 hover:bg-white/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-red'

export function Panel({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <section className="min-w-0 space-y-4 rounded-2xl border border-zinc-800 bg-zinc-900 p-4 sm:p-5">
      <div>
        <h2 className="font-heading text-lg font-bold text-white">{title}</h2>
        {note && <p className="mt-1 text-sm text-zinc-400">{note}</p>}
      </div>
      {children}
    </section>
  )
}
const Failed = ({ title }: { title: string }) => (
  <Panel title={title}><p role="alert" className="text-sm text-red-300">These figures could not be loaded. Reload the page to try again.</p></Panel>
)
function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="min-w-0 rounded-xl border border-zinc-800 p-3">
      <dt className="text-xs font-semibold text-zinc-400">{label}</dt>
      <dd className="mt-1 text-xl font-black tabular-nums text-white">{value}</dd>
      {sub && <dd className="text-xs text-zinc-400">{sub}</dd>}
    </div>
  )
}
/** Name on the left, figures on the right; long names wrap. */
function Rows({ rows, empty }: { rows: { name: string; value: string }[]; empty: string }) {
  if (rows.length === 0) return <p className="text-sm text-zinc-400">{empty}</p>
  return (
    <ul className="divide-y divide-zinc-800 text-sm">
      {rows.map((r) => (
        <li key={r.name} className="flex items-baseline justify-between gap-3 py-2">
          <span className="min-w-0 break-words text-zinc-200">{r.name}</span>
          <span className="shrink-0 text-right tabular-nums text-zinc-400">{r.value}</span>
        </li>
      ))}
    </ul>
  )
}

function Period({ p }: { p: PeriodFigures }) {
  const rows: [string, string][] = [
    ['Visitors', int(p.visitors)], ['Sessions', int(p.sessions)], ['Page views', int(p.views)],
    ['Paid orders', int(p.orders)], ['Conversion rate', p.conversion === null ? '—' : `${p.conversion.toFixed(1)}%`],
    ['Average order', p.aovPence === null ? '—' : gbp(p.aovPence)], ['Net sales (after refunds)', gbp(p.netPence)],
    ['New customers', int(p.newCustomers)], ['Returning customers', int(p.returningCustomers)],
  ]
  return (
    <Panel title={PERIOD_LABELS[p.id]}>
      <dl className="divide-y divide-zinc-800 text-sm">
        {rows.map(([label, value]) => (
          <div key={label} className="flex items-baseline justify-between gap-3 py-2">
            <dt className="text-zinc-400">{label}</dt><dd className="font-bold tabular-nums text-white">{value}</dd>
          </div>
        ))}
      </dl>
    </Panel>
  )
}

export function OverviewPanels({ data, mode, tags }: { data: Overview; mode: TrendMode; tags: { name: string; on: boolean }[] }) {
  const { performance: perf, campaigns: c } = data
  return (
    <>
      {!perf ? <Failed title="Visitors and orders" /> : (
        <>
          <div className="grid gap-4 lg:grid-cols-3">{perf.periods.map((p) => <Period key={p.id} p={p} />)}</div>
          <Panel title="Site traffic" note={perf.since
            ? `Counted by this site since ${ukDate(londonYmd(perf.since))}. Conversion compares visitors with orders placed since then.`
            : 'Counted by this site. No visits yet: figures appear as soon as someone opens the shop.'}>
            <TrafficTrend days={perf.days} mode={mode} today={data.today} />
            <p className="text-xs text-zinc-400">
              Someone who visits on two days counts twice in a week or month, because visitors cannot be recognised from one day to the next.
              Staff, bots and people who declined analytics are not counted.
            </p>
            <div className="grid gap-5 md:grid-cols-2">
              <div>
                <h3 className="text-sm font-bold text-white">Most viewed this month</h3>
                <Rows rows={perf.pages.map((p) => ({ name: p.path === '/' ? 'Home' : p.path, value: `${int(p.views)} view${p.views === 1 ? '' : 's'}` }))} empty="No page views yet." />
              </div>
              <div>
                <h3 className="text-sm font-bold text-white">Connected tracking tags</h3>
                <Rows rows={tags.map((t) => ({ name: t.name, value: t.on ? 'Connected' : 'Not set up' }))} empty="" />
                <Link href="/admin/marketing#pixels" className={`${link} mt-3`}>Edit tracking tags</Link>
              </div>
            </div>
          </Panel>
        </>
      )}

      {!c ? <Failed title="Campaigns and channels" /> : (
        <Panel title="Campaigns and channels" note="Results are for this month so far.">
          <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat label="Active voucher campaigns" value={int(c.campaigns)} sub={`${int(c.codes)} unused codes`} />
            <Stat label="Vouchers redeemed" value={int(c.vouchers.total.redeemed)} sub={`${gbp(c.vouchers.total.discount_pence)} discount given`} />
            <Stat label="Active promo codes" value={int(c.promos.length)} sub={`${int(c.flashDeals)} flash deal${c.flashDeals === 1 ? '' : 's'} on`} />
            <Stat label="Email subscribers" value={int(c.subscribers)} sub={`${int(c.joined)} joined, ${int(c.left)} left`} />
          </dl>
          <div className="grid gap-5 md:grid-cols-3">
            <div>
              <h3 className="text-sm font-bold text-white">Top deals</h3>
              <Rows rows={c.deals.map((d) => ({ name: d.name, value: `${int(d.sold)} sold · ${gbp(d.netPence)}` }))} empty="No deals sold this month." />
            </div>
            <div>
              <h3 className="text-sm font-bold text-white">Voucher campaigns and booklets</h3>
              <Rows rows={c.vouchers.top.filter((t) => t.redeemed > 0).slice(0, 5).map((t) => ({ name: t.name, value: `${int(t.redeemed)} used · ${gbp(t.revenue_pence)}` }))} empty="No vouchers redeemed this month." />
            </div>
            <div>
              <h3 className="text-sm font-bold text-white">Promo codes</h3>
              <Rows rows={c.promos.slice(0, 5).map((p) => ({ name: p.code, value: `${int(p.uses)} order${p.uses === 1 ? '' : 's'}` }))} empty="No promo codes are active." />
            </div>
          </div>
        </Panel>
      )}
    </>
  )
}

const STATUS: Record<AuditStatus, { label: string; icon: typeof CheckCircle2; tone: string }> = {
  pass: { label: 'Ready', icon: CheckCircle2, tone: 'text-emerald-400' },
  warning: { label: 'Could be better', icon: AlertTriangle, tone: 'text-amber-300' },
  action: { label: 'Needs action', icon: XCircle, tone: 'text-red-300' },
}
const VISIBILITY_TITLE = 'Search and AI visibility'

export const VisibilityLoading = () => <Panel title={VISIBILITY_TITLE}><p role="status" className="text-sm text-zinc-400">Checking the live site…</p></Panel>

/** Runs the same checks as AI Visibility Check, each time the page opens. */
export async function VisibilitySnapshot() {
  const audit = await collectVisibilityAudit().catch((err) => { console.error('Marketing overview: visibility failed', err); return null })
  if (!audit) return <Failed title={VISIBILITY_TITLE} />
  return (
    <Panel title={VISIBILITY_TITLE} note={`${audit.passed} of ${audit.total} technical checks passed, checked just now (${londonTime(audit.generatedAt)}). This is not a position in Google or in AI answers, which this site cannot measure.`}>
      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {(Object.keys(audit.groups) as AuditGroup[]).map((g) => <Stat key={g} label={GROUP_LABELS[g]} value={`${audit.groups[g].passed}/${audit.groups[g].total}`} />)}
      </dl>
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {readiness(audit.checks).map((t) => {
          const { label, icon: Icon, tone } = STATUS[t.status]
          return (
            <li key={t.label} className="min-w-0 rounded-xl border border-zinc-800 p-3 text-sm">
              <p className="font-bold text-white">{t.label}</p>
              <p className={`mt-1 flex items-center gap-1.5 font-semibold ${tone}`}><Icon className="h-4 w-4 shrink-0" aria-hidden="true" />{label}</p>
              <p className="mt-1 break-words text-zinc-400">{t.detail}</p>
            </li>
          )
        })}
      </ul>
      <div className="flex flex-wrap gap-2">
        <Link href="/admin/marketing/visibility" className={link}>Open the full check</Link>
        <Link href="/admin/marketing/seo" className={link}>Edit SEO, AEO &amp; GEO</Link>
        <Link href="/admin/marketing#social" className={link}>Edit social links</Link>
      </div>
    </Panel>
  )
}
