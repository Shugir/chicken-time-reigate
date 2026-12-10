import { Blocks } from 'lucide-react'
import { ReportsShell } from '@/components/admin/reports/ReportsShell'
import { ReportBuilder } from '@/components/admin/reports/ReportBuilder'

export default function ReportBuilderPage() {
  return (
    <ReportsShell icon={Blocks} title="Report Builder" description="Design your own A4 report from blocks, preview it live, save it as a template and run it again in one click.">
      <ReportBuilder />
    </ReportsShell>
  )
}
