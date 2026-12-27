import { NextRequest } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { getUserPermissions } from '@/lib/get-user-permissions'
import { isBot, visitKeys, visitPage } from '@/lib/marketing/visits'

export const dynamic = 'force-dynamic'

const MAX_BODY = 600
const done = (status = 204) => new Response(null, { status })

/**
 * Counts one page view: POST { path }. Answers 204 whether or not it was counted, so nothing can
 * be learned from it. No cookie is set, and the address and browser are only used to make a hash.
 */
export async function POST(request: NextRequest) {
  // Only this site's own pages send these.
  const origin = request.headers.get('origin')
  if (!origin || URL.parse(origin)?.host !== request.headers.get('host')) return done(403)
  if (Number(request.headers.get('content-length') ?? 0) > MAX_BODY) return done(413)

  const text = await request.text()
  if (text.length > MAX_BODY) return done(413)
  let page: string | null = null
  try { page = visitPage(JSON.parse(text)?.path) } catch { /* not JSON */ }
  if (!page) return done(400)

  const userAgent = request.headers.get('user-agent')
  if (isBot(userAgent)) return done()
  try {
    // Signed-in staff looking at the shop front are not visitors.
    if (request.cookies.getAll().some((c) => c.name.startsWith('sb-')) && await getUserPermissions()) return done()

    const ip = request.headers.get('x-real-ip')?.trim() || request.headers.get('x-forwarded-for')?.split(',')[0].trim() || 'unknown'
    const { visitor, network } = visitKeys(ip, userAgent!, process.env.SUPABASE_SERVICE_ROLE_KEY!)
    const { error } = await supabaseAdmin.rpc('record_page_view', { p_visitor: visitor, p_network: network, p_path: page })
    if (error) console.error('Page view not counted', error.message)
  } catch (err) {
    console.error('Page view not counted', err)
  }
  return done()
}
