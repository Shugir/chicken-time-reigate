import { ChartPie } from 'lucide-react'
import { ReportsShell } from '@/components/admin/reports/ReportsShell'
import { ReportsHub } from '@/components/admin/reports/ReportsHub'

export default function ReportsHubPage() {
  return (
    <ReportsShell icon={ChartPie} title="Reports Hub" description="Day end, sales & VAT, profit and loss, refunds, Stripe, deals and drivers. Print on A4 or the 80mm roll, or export CSV for your accountant.">
      <ReportsHub />
    </ReportsShell>
  )
}
