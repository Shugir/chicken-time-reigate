import { describe, it, expect, vi, beforeEach } from 'vitest'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { NextRequest } from 'next/server'

type Perms = { email: string; role: 'owner' | 'staff'; permissions: string[]; isOwner: boolean } | null
let perms: Perms
const touched: string[] = []

vi.mock('@/lib/get-user-permissions', async (orig) => ({
  ...(await orig<typeof import('@/lib/get-user-permissions')>()),
  getUserPermissions: async () => perms,
}))

/** Any query resolves empty; records which tables were reached (nothing may be, when denied). */
function query(table: string) {
  touched.push(table)
  const q: Record<string, unknown> = {}
  for (const m of ['select', 'eq', 'in', 'order', 'update', 'is']) q[m] = () => q
  q.single = async () => ({ data: { driver_id: null }, error: null })
  q.then = (resolve: (v: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(resolve)
  return q
}
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => query(t) } }))

import { GET as kitchenOrders } from '@/app/api/kitchen/orders/route'
import { GET as kitchenDelivery } from '@/app/api/kitchen/delivery/route'
import { PATCH as kitchenDeliveryPatch } from '@/app/api/kitchen/delivery/[id]/route'
import { GET as drivers } from '@/app/api/drivers/route'

const patch = () => kitchenDeliveryPatch(
  new NextRequest('http://x/api/kitchen/delivery/o1', { method: 'PATCH', body: JSON.stringify({ delivery_status: 'delivered' }) }),
  { params: Promise.resolve({ id: 'o1' }) },
)
const ROUTES: [string, () => Promise<Response>][] = [
  ['GET /api/kitchen/orders', () => kitchenOrders()],
  ['GET /api/kitchen/delivery', () => kitchenDelivery()],
  ['PATCH /api/kitchen/delivery/[id]', patch],
  ['GET /api/drivers', () => drivers()],
]

beforeEach(() => { touched.length = 0 })

describe.each(ROUTES)('%s', (_name, call) => {
  it('401 when not signed in as staff, nothing read or written', async () => {
    perms = null
    expect((await call()).status).toBe(401)
    expect(touched).toEqual([])
  })
  it('403 without the Kitchen permission', async () => {
    perms = { email: 'd@x', role: 'staff', permissions: ['Driver'], isOwner: false }
    expect((await call()).status).toBe(403)
    expect(touched).toEqual([])
  })
  it('allowed for Kitchen staff and owners', async () => {
    perms = { email: 'k@x', role: 'staff', permissions: ['Kitchen'], isOwner: false }
    expect((await call()).status).toBe(200)
    perms = { email: 'o@x', role: 'owner', permissions: [], isOwner: true }
    expect((await call()).status).toBe(200)
  })
})

/**
 * Sweep: every staff API route must call an auth check before anything else. A new route
 * that forgets one fails here. Customer-facing routes live elsewhere (/api/checkout, /api/track…).
 */
describe('every staff API route checks auth', () => {
  const AUTH = /getUserPermissions|requireKitchen|requireReports|requireMarketing|requireDesignPage|voucher(?:Admin|Owner)Route[<(]|customer(?:Admin|Change)Route[<(]|auth\.getUser\(/
  const root = join(process.cwd(), 'app', 'api')
  const routes: string[] = []
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name)
      if (statSync(p).isDirectory()) walk(p)
      else if (name === 'route.ts') routes.push(p)
    }
  }
  for (const area of ['admin', 'kitchen', 'driver', 'drivers', 'push']) walk(join(root, area))
  // Public by design: only says whether push is configured and returns the VAPID *public* key.
  const PUBLIC = new Set([join('push', 'status', 'route.ts')])
  routes.splice(0, routes.length, ...routes.filter((p) => !PUBLIC.has(p.slice(root.length + 1))))

  it('includes the push subscribe route', () => {
    expect(routes.some((p) => p.endsWith(join('push', 'subscribe', 'route.ts')))).toBe(true)
  })

  it.each(routes.map((p) => [p.slice(root.length)]))('%s', (rel) => {
    expect(readFileSync(join(root, rel), 'utf8')).toMatch(AUTH)
  })
})

/**
 * Sweep: every staff screen layout checks the signed-in staff member server-side before
 * rendering its board. /ops is the combined Kitchen + Dispatch app.
 */
describe('every staff screen layout checks auth', () => {
  it.each(['kitchen/layout.tsx', 'ops/layout.tsx'])('app/%s', (rel) => {
    const src = readFileSync(join(process.cwd(), 'app', rel), 'utf8')
    expect(src).toMatch(/getUserPermissions\(\)/)
    expect(src).toMatch(/AccessDenied/)
  })
})
