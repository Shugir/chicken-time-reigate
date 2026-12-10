import { Wallet } from 'lucide-react'
import { ReportsShell } from '@/components/admin/reports/ReportsShell'
import { ExpensesClient } from '@/components/admin/reports/ExpensesClient'

export default function ExpensesPage() {
  return (
    <ReportsShell icon={Wallet} title="Expenses" description="Log what the shop spends, with reclaimable VAT for the VAT return. Export for your accountant.">
      <ExpensesClient />
    </ReportsShell>
  )
}
