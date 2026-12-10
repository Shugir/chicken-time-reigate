import { NextRequest, NextResponse } from 'next/server'
import { requireReports } from '@/lib/reports/require-reports'
import { parseReportQuery, reportMeta } from '@/lib/reports/request'
import { loadReportInput } from '@/lib/reports/load'
import { BUILDERS } from '@/lib/reports/engine'

export const dynamic = 'force-dynamic'

/** GET ?report=sales&from=YYYY-MM-DD&to=YYYY-MM-DD&bucket=day|week|month|year → { doc, store, meta } */
export async function GET(request: NextRequest) {
  const gate = await requireReports()
  if ('response' in gate) return gate.response

  const parsed = parseReportQuery(Object.fromEntries(request.nextUrl.searchParams))
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 })
  const { report, range, bucket } = parsed.value

  try {
    const { input, store } = await loadReportInput(report, range, bucket)
    const doc = BUILDERS[report](input)
    const meta = reportMeta(range, gate.perms.email)
    return NextResponse.json({ doc, store, meta })
  } catch (err) {
    console.error('Report failed', report, err)
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Could not build the report' }, { status: 500 })
  }
}
