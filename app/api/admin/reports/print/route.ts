import { NextRequest, NextResponse } from 'next/server'
import { requireReports } from '@/lib/reports/require-reports'
import { parseReportQuery, reportMeta } from '@/lib/reports/request'
import { loadReportInput } from '@/lib/reports/load'
import { BUILDERS } from '@/lib/reports/engine'
import { generateReportBuffer, sendToPrinter } from '@/lib/printer'

export const dynamic = 'force-dynamic'

/** POST { report, from, to, bucket } → the summary on the network thermal printer (same target as dispatch tickets). */
export async function POST(request: NextRequest) {
  const gate = await requireReports()
  if ('response' in gate) return gate.response

  const parsed = parseReportQuery((await request.json().catch(() => null)) ?? {})
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 })
  const { report, range, bucket } = parsed.value

  let buffer: Buffer
  try {
    const { input, store } = await loadReportInput(report, range, bucket)
    buffer = generateReportBuffer(BUILDERS[report](input), store, reportMeta(range, gate.perms.email))
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Could not build the report' }, { status: 500 })
  }
  try {
    await sendToPrinter(buffer, 'localhost', 9100)
    return NextResponse.json({ success: true })
  } catch (err) {
    return NextResponse.json({ error: 'Printer unreachable', details: err instanceof Error ? err.message : String(err) }, { status: 502 })
  }
}
