import { NextResponse } from 'next/server'
import { requireMarketing } from '@/lib/marketing/require-marketing'
import { collectVisibilityAudit } from '@/lib/marketing/visibility-audit-server'

export const dynamic = 'force-dynamic'

/** Runs the live technical visibility audit. */
export async function GET() {
  const gate = await requireMarketing()
  if ('response' in gate) return gate.response

  try {
    return NextResponse.json(await collectVisibilityAudit(), { headers: { 'Cache-Control': 'no-store' } })
  } catch (err) {
    console.error('Visibility audit failed', err)
    return NextResponse.json({ error: 'Could not run the audit' }, { status: 500 })
  }
}
