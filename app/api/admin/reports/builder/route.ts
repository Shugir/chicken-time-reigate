import { NextRequest, NextResponse } from 'next/server'
import { requireReports } from '@/lib/reports/require-reports'
import { parseReportQuery, reportMeta } from '@/lib/reports/request'
import { loadReportInput } from '@/lib/reports/load'
import { builderParts } from '@/lib/reports/builder'

export const dynamic = 'force-dynamic'

/** GET ?from=&to=&bucket= → every Report Builder block's content for the period: { parts, store, meta }. */
export async function GET(request: NextRequest) {
  const gate = await requireReports()
  if ('response' in gate) return gate.response

  const sp = request.nextUrl.searchParams
  // The sales report loads everything the builder needs: item lines and menu categories.
  const parsed = parseReportQuery({ report: 'sales', from: sp.get('from'), to: sp.get('to'), bucket: sp.get('bucket') ?? undefined })
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 })
  const { range, bucket } = parsed.value

  try {
    const { input, store } = await loadReportInput('sales', range, bucket)
    return NextResponse.json({ parts: builderParts(input), store, meta: reportMeta(range, gate.perms.email) })
  } catch (err) {
    console.error('Report builder data failed', err)
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Could not load report data' }, { status: 500 })
  }
}
