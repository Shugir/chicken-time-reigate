import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'
import { getStaffUser } from '@/lib/maintenance/staff'
import { readMaintenanceState } from '@/lib/maintenance/state'
import { signInTo } from '@/lib/safe-next'
import {
  canSkipIdentityLookup,
  decideMaintenanceAccess,
  hasSupabaseSessionCookie,
  isPwaPublicPath,
  MAINTENANCE_HEADERS,
  MAINTENANCE_PATH,
  MAINTENANCE_STATUS,
} from '@/lib/maintenance/gate'

// Next.js 16 renamed the `middleware` file convention to `proxy`. Same request-time
// behaviour, same Supabase session refresh, same redirect for anyone not signed in —
// plus the Store Maintenance Mode gate, which has to run on every route to be a gate.

/** Routes that already require a signed-in user before the page renders. */
const PROTECTED_PREFIXES = ['/admin', '/kitchen', '/account', '/driver', '/ops']

function isProtected(pathname: string) {
  // An app's manifest sits under its scope (/admin/manifest.webmanifest) but browsers
  // fetch it without credentials: it must never bounce to /sign-in.
  if (isPwaPublicPath(pathname)) return false
  return PROTECTED_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`))
}

export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request })

  const { pathname, search } = request.nextUrl

  // One settings read per request. It returns null when the shop is open, when the row
  // cannot be read (fail open — never take the site down over a transient error), and
  // for every path the gate would allow anyway. It is TTL-cached (lib/maintenance/state)
  // and flushed by the admin settings save, so a toggle still lands on the next request.
  const maintenanceOn = await readMaintenanceState()

  const canSkipIdentity = canSkipIdentityLookup({
    pathname,
    maintenanceOn,
    hasSessionCookie: hasSupabaseSessionCookie(request.cookies.getAll()),
  })

  if (canSkipIdentity) {
    // Anonymous visitor, shop open, public route: the gate would allow it and there is
    // no session to refresh, so no Supabase round trip is needed at all.
    if (pathname === MAINTENANCE_PATH) {
      // A stray /maintenance visit has to go home when the shop is open.
      const decision = decideMaintenanceAccess({ pathname, search, maintenanceOn, signedIn: false, isStaff: false })
      if (decision.type === 'redirect') return NextResponse.redirect(new URL(decision.to, request.url))
    }
    return response
  }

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

  // The back office keeps its own rule: no session means sign in first, then back to the
  // page asked for, so signing in to the kitchen app opens the kitchen and not the admin.
  if (!user && isProtected(pathname)) {
    return NextResponse.redirect(new URL(signInTo(pathname + search), request.url))
  }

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
