import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'
import { getStaffUser } from '@/lib/maintenance/staff'
import { readMaintenanceState } from '@/lib/maintenance/state'
import {
  decideMaintenanceAccess,
  MAINTENANCE_HEADERS,
  MAINTENANCE_PATH,
  MAINTENANCE_STATUS,
} from '@/lib/maintenance/gate'

// Next.js 16 renamed the `middleware` file convention to `proxy`. Same request-time
// behaviour, same Supabase session refresh, same redirect for anyone not signed in —
// plus the Store Maintenance Mode gate, which has to run on every route to be a gate.

/** Routes that already require a signed-in user before the page renders. */
const PROTECTED_PREFIXES = ['/admin', '/kitchen', '/account', '/driver']

function isProtected(pathname: string) {
  return PROTECTED_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`))
}

export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request })

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll()
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value)
          )
          response = NextResponse.next({ request })
          cookiesToSet.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, options)
          )
        },
      },
    }
  )

  const {
    data: { user },
  } = await supabase.auth.getUser()

  const { pathname, search } = request.nextUrl

  // The back office keeps its own rule: no session means sign in first.
  if (!user && isProtected(pathname)) {
    return NextResponse.redirect(new URL('/sign-in', request.url))
  }

  // One settings read per request. It returns null when the shop is open, when the row
  // cannot be read (fail open — never take the site down over a transient error), and
  // for every path the gate would allow anyway.
  const maintenanceOn = await readMaintenanceState()

  if (!maintenanceOn) {
    // Still worth a decision: a stray /maintenance visit has to go home when the shop is open.
    if (pathname === MAINTENANCE_PATH) {
      const isStaff = user ? (await getStaffUser(user.email)) : false
      const decision = decideMaintenanceAccess({ pathname, search, maintenanceOn, signedIn: !!user, isStaff })
      if (decision.type === 'redirect') return NextResponse.redirect(new URL(decision.to, request.url))
      return response
    }
    return response
  }

  const isStaff = user ? (await getStaffUser(user.email)) : false
  const decision = decideMaintenanceAccess({ pathname, search, maintenanceOn, signedIn: !!user, isStaff })

  switch (decision.type) {
    case 'allow':
      return response
    case 'redirect':
      return NextResponse.redirect(new URL(decision.to, request.url))
    case 'reject':
      return NextResponse.json(decision.body, { status: decision.status })
    case 'rewrite': {
      // Serve the maintenance page in place of the requested route. The 503 plus
      // no-store is what keeps crawlers from indexing a closed shop and what makes the
      // toggle take effect on the very next request.
      const rewrite = NextResponse.rewrite(new URL(MAINTENANCE_PATH, request.url), {
        status: MAINTENANCE_STATUS,
      })
      for (const [key, value] of Object.entries(MAINTENANCE_HEADERS)) {
        rewrite.headers.set(key, value)
      }
      return rewrite
    }
  }
}

export const config = {
  // Everything except Next's own static output and images, whose names never collide
  // with a route and which must keep loading for the maintenance page itself.
  matcher: ['/((?!_next/static|_next/image).*)'],
}
