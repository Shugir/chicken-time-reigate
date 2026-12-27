import { Wallet } from 'lucide-react'
import { ReportsShell } from '@/components/admin/reports/ReportsShell'
import { ExpensesClient } from '@/components/admin/reports/ExpensesClient'
import { getStoreBasics } from '@/lib/marketing-settings-server'
import { vatDisplay } from '@/lib/vat'

export const dynamic = 'force-dynamic'

export default async function ExpensesPage() {
  const vatRegistered = vatDisplay(await getStoreBasics()) !== null
  return (
    <ReportsShell icon={Wallet} title="Expenses" description="Log what the shop spends, with reclaimable VAT for the VAT return. Export for your accountant.">
      <ExpensesClient vatRegistered={vatRegistered} />
    </ReportsShell>
  )
}
