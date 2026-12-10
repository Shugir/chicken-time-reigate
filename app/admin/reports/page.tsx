import Link from 'next/link'
import { ChartPie, Wallet } from 'lucide-react'
import { ReportsShell } from '@/components/admin/reports/ReportsShell'

export default function ReportsHubPage() {
  return (
    <ReportsShell icon={ChartPie} title="Reports Hub" description="Profit and loss, VAT and Stripe fee reports are coming here soon.">
      <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-5 sm:p-6 space-y-3">
        <p className="text-sm text-zinc-300">Start by logging shop expenses so the reports have something to work with.</p>
        <Link href="/admin/reports/expenses" className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-brand-red px-4 text-sm font-bold text-white hover:bg-red-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white">
          <Wallet className="w-4 h-4" aria-hidden="true" />Go to Expenses
        </Link>
      </div>
    </ReportsShell>
  )
}
