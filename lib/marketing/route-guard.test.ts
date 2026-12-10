import { describe, it, expect, vi, beforeEach } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import path from 'node:path'

const root = path.resolve(__dirname, '..', '..')

function routeFiles(dir: string): string[] {
  const abs = path.join(root, dir)
  return readdirSync(abs).flatMap((name) => {
    const p = path.join(abs, name)
    if (statSync(p).isDirectory()) return routeFiles(path.join(dir, name))
    return name === 'route.ts' ? [path.join(dir, name)] : []
  })
}

// Static sweep: a new Marketing route cannot ship without the Marketing gate.
describe('every /api/admin/marketing/** handler requires Marketing', () => {
  const files = routeFiles('app/api/admin/marketing')

  it('finds the routes', () => {
    expect(files.length).toBeGreaterThanOrEqual(1)
  })

  for (const file of files) {
    it(file, () => {
      const src = readFileSync(path.join(root, file), 'utf8')
      expect(src).toContain("from '@/lib/marketing/require-marketing'")
      const handlers = [...src.matchAll(/export async function (GET|POST|PUT|PATCH|DELETE)\b[\s\S]*?\n}/g)]
      expect(handlers.length).toBeGreaterThan(0)
      for (const [body, method] of handlers) {
        // The gate must be the first await in the handler, before any query.
        const firstAwait = body.match(/await\s+([\w.]+)\(/)?.[1]
        expect(firstAwait, `${file} ${method}`).toBe('requireMarketing')
      }
    })
  }
})

type Perms = { email: string; role: 'owner' | 'staff'; permissions: string[]; isOwner: boolean } | null
let perms: Perms
const touched: string[] = []

vi.mock('@/lib/get-user-permissions', async (orig) => ({
  ...(await orig<typeof import('@/lib/get-user-permissions')>()),
  getUserPermissions: async () => perms,
}))

/** The settings read resolves to no row; records which tables were reached (none may be, when denied). */
function query(table: string) {
  touched.push(table)
  const q: Record<string, unknown> = {}
  for (const m of ['select', 'eq', 'update']) q[m] = () => q
  q.maybeSingle = async () => ({ data: null, error: null })
  return q
}
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => query(t) } }))

import { GET } from '@/app/api/admin/marketing/route'

beforeEach(() => { touched.length = 0 })

describe('GET /api/admin/marketing', () => {
  it('401 when not signed in as staff, nothing read', async () => {
    perms = null
    expect((await GET()).status).toBe(401)
    expect(touched).toEqual([])
  })
  it('403 for staff with only StoreSettings, nothing read', async () => {
    perms = { email: 's@x', role: 'staff', permissions: ['StoreSettings'], isOwner: false }
    expect((await GET()).status).toBe(403)
    expect(touched).toEqual([])
  })
  it('200 for Marketing staff and owners', async () => {
    perms = { email: 'm@x', role: 'staff', permissions: ['Marketing'], isOwner: false }
    const res = await GET()
    expect(res.status).toBe(200)
    expect((await res.json()).whatsapp_enabled).toBe(false)
    perms = { email: 'o@x', role: 'owner', permissions: [], isOwner: true }
    expect((await GET()).status).toBe(200)
    expect(touched).toContain('marketing_settings')
  })
})
