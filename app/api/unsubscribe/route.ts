import { NextResponse, type NextRequest } from 'next/server'
import { setMarketingOptIn } from '@/lib/marketing/consent'
import { readUnsubscribeToken } from '@/lib/marketing/unsubscribe-token'

export const dynamic = 'force-dynamic'

async function readFields(request: NextRequest): Promise<Record<string, unknown>> {
  try {
    if (request.headers.get('content-type')?.includes('application/json')) {
      const body: unknown = await request.json()
      return body && typeof body === 'object' ? (body as Record<string, unknown>) : {}
    }
    return Object.fromEntries(await request.formData())
  } catch {
    return {} // no body, or one that cannot be read: the address may still carry the token
  }
}

/**
 * Stops marketing email for the account in a signed token. No sign-in. Three callers:
 *  - Gmail, Yahoo and others (RFC 8058): token in the address, List-Unsubscribe=One-Click in
 *    the body. They must get a plain answer, never a redirect.
 *  - the button on /unsubscribe: an ordinary form, which works without JavaScript and is
 *    sent back to the page to see the result.
 *  - JSON {token}.
 *
 * There is deliberately no GET: mail scanners open links, and must not unsubscribe anybody.
 */
export async function POST(request: NextRequest) {
  const fields = await readFields(request)
  const fromPage = fields.from === 'page'
  const token = fields.token ?? request.nextUrl.searchParams.get('token')
  // Relative, so it stays on whichever host the customer is using.
  const backToPage = (query: Record<string, string>) =>
    new Response(null, { status: 303, headers: { Location: `/unsubscribe?${new URLSearchParams(query)}` } })

  const link = readUnsubscribeToken(token)
  if (!link.ok) {
    return fromPage
      ? backToPage({ status: link.reason })
      : NextResponse.json({ error: link.reason === 'expired' ? 'This link has expired.' : 'This link is not valid.', reason: link.reason }, { status: 400 })
  }
  try {
    await setMarketingOptIn(link.userId, false, 'unsubscribe_link')
  } catch (err) {
    console.error('Unsubscribe failed', link.userId, err)
    return fromPage
      ? backToPage({ status: 'error', token: String(token) })
      : NextResponse.json({ error: 'Could not unsubscribe. Please try again.' }, { status: 500 })
  }
  return fromPage ? backToPage({ status: 'done' }) : NextResponse.json({ unsubscribed: true })
}
