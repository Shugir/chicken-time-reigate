import { NextResponse } from 'next/server'
import { requireMarketing } from '@/lib/marketing/require-marketing'
import { deepInfraModel, isDeepInfraConfigured } from '@/lib/ai/deepinfra'

export const dynamic = 'force-dynamic'

/** Whether the AI Assistant is set up. Never returns the key. */
export async function GET() {
  const gate = await requireMarketing()
  if ('response' in gate) return gate.response
  return NextResponse.json({ configured: isDeepInfraConfigured(), model: deepInfraModel() }, { headers: { 'Cache-Control': 'no-store' } })
}
