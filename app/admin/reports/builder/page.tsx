import { Blocks } from 'lucide-react'
import { ReportsShell } from '@/components/admin/reports/ReportsShell'

export default function ReportBuilderPage() {
  return (
    <ReportsShell icon={Blocks} title="Report Builder" description="Build custom reports from orders, refunds, fees and expenses.">
      <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-5 sm:p-6">
        <p className="text-sm text-zinc-400">Coming soon.</p>
      </div>
    </ReportsShell>
  )
}
