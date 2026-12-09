import { NextRequest, NextResponse, after } from 'next/server'
import { sendContactEmail } from '@/lib/email'
import { parseContactMessage } from '@/lib/contact/parse-contact'

export const dynamic = 'force-dynamic'

/**
 * /contact form submissions. Validates, answers at once, and sends through Resend
 * in after() so the serverless function stays alive until the email is out.
 */
export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null)
  const result = parseContactMessage(body)
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: 400 })

  after(() => sendContactEmail(result.message))
  return NextResponse.json({ success: true })
}
