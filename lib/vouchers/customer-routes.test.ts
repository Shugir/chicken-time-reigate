import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

// The customer voucher routes against a small in-memory database.
type Row = Record<string, unknown>
const CODE = '000000000018'
const DAY = 86_400_000
let tables: Record<string, Row[]>
let user: Row | null
let claimError: string | null
let codeClashes: number
let brokenTable: string | null
let blocked: boolean
let rpcs: string[]
let send: ReturnType<typeof vi.fn<(...args: unknown[]) => Promise<{ ok: boolean; id: string | null }>>>

vi.mock('@/lib/email', () => ({ sendWelcomeVoucherEmail: (...args: unknown[]) => send(...args) }))
vi.mock('@supabase/ssr', () => ({ createServerClient: () => ({ auth: { getUser: async () => ({ data: { user } }) } }) }))
vi.mock('@/lib/supabase-admin', () => ({
  supabaseAdmin: {
    from(table: string) {
      const rows = () => (tables[table] ??= [])
      const filters: ((r: Row) => boolean)[] = []
      let write: (() => { data: unknown; error: unknown }) | null = null
      const matching = () => rows().filter((r) => filters.every((f) => f(r)))
      const joined = (r: Row): Row => ({ ...r, voucher_campaigns: tables.voucher_campaigns.find((c) => c.id === r.campaign_id) })
      const run = () => {
        if (brokenTable === table) return { data: null, count: null, error: { code: 'XX000' } }
        if (write) return write()
        const data = matching().map((r) => (table === 'vouchers' ? joined(r) : r))
        return { data, count: data.length, error: null }
      }
      const q: Record<string, unknown> = {}
      q.select = q.order = () => q
      q.eq = (k: string, v: unknown) => { filters.push((r) => r[k] === v); return q }
      // A column these rows leave out is null.
      q.is = (k: string, v: null) => { filters.push((r) => (r[k] ?? null) === v); return q }
      q.lte = (k: string, v: string) => { filters.push((r) => String(r[k]) <= v); return q }
      q.gt = (k: string, v: string) => { filters.push((r) => String(r[k]) > v); return q }
      q.insert = (row: Row) => {
        write = () => {
          const clash = table === 'vouchers'
            ? rows().some((r) => r.id === row.id) || codeClashes-- > 0
            : rows().some((r) => r.batch_id === row.batch_id && r.user_id === row.user_id)
          if (clash) return { data: null, error: { code: '23505' } }
          rows().push(table === 'vouchers' ? { status: 'active', uses_count: 0, valid_from: new Date(0).toISOString(), ...row } : { status: 'queued', ...row })
          return { data: null, error: null }
        }
        return q
      }
      q.upsert = (row: Row) => { write = () => { if (!rows().some((r) => r.id === row.id)) rows().push(row); return { data: null, error: null } }; return q }
      q.update = (patch: Row) => { write = () => { const hit = matching(); hit.forEach((r) => Object.assign(r, patch)); return { data: hit, error: null } }; return q }
      q.maybeSingle = async () => { const r = run(); return { ...r, data: Array.isArray(r.data) ? r.data[0] ?? null : r.data } }
      q.then = (resolve: (r: unknown) => unknown) => resolve(run())
      return q
    },
    async rpc(fn: string) {
      rpcs.push(fn)
      if (fn === 'begin_voucher_attempt') return { data: blocked ? null : 'attempt', error: null }
      return { data: null, error: fn === 'claim_voucher' && claimError ? { code: claimError } : null }
    },
  },
}))

import { GET as my } from '@/app/api/vouchers/my/route'
import { POST as claim } from '@/app/api/vouchers/claim/route'
import { POST as welcome } from '@/app/api/vouchers/welcome/route'

const get = () => my(new NextRequest('http://x/'))
const post = (handler: (request: NextRequest) => Promise<Response>, body: unknown = {}) => handler(new NextRequest('http://x/', { method: 'POST', body: JSON.stringify(body) }))
const ago = (ms: number) => new Date(Date.now() - ms).toISOString()

beforeEach(() => {
  user = { id: 'u1', email: 'a@b.test', created_at: ago(60_000), user_metadata: { full_name: 'Jane' } }
  tables = {
    voucher_campaigns: [{
      id: 'c1', name: 'Internal name', is_signup_offer: true, is_active: true, default_max_uses: 1, created_at: ago(30 * DAY),
      customer_title: '£5 OFF', customer_subtitle: null, offer_type: 'fixed_cart', discount_pence: 500, discount_percent: null,
      min_order_pence: 1500, applicable_deal_ids: [], applicable_item_ids: [], order_channel: 'all',
    }],
  }
  claimError = brokenTable = null; codeClashes = 0; blocked = false; rpcs = []
  send = vi.fn(async () => ({ ok: true, id: 'msg_1' }))
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('POST /api/vouchers/welcome', () => {
  it('issues one 12-digit voucher and emails it once, however often it is called', async () => {
    await Promise.all([post(welcome), post(welcome)])
    expect(await (await post(welcome)).json()).toEqual({ issued: true })
    expect(tables.vouchers).toHaveLength(1)
    expect(tables.vouchers[0]).toMatchObject({ assigned_user_id: 'u1', campaign_id: 'c1', max_uses: 1, code: expect.stringMatching(/^\d{12}$/) })
    expect(tables.voucher_batches).toMatchObject([{ issuance_mode: 'signup_auto', total_codes: 1 }])
    expect(send).toHaveBeenCalledTimes(1)
    expect(send).toHaveBeenCalledWith('a@b.test', expect.objectContaining({ userId: 'u1', code: tables.vouchers[0].code, name: 'Jane', title: '£5 OFF' }))
    expect(tables.voucher_email_logs).toMatchObject([{ status: 'sent', provider_message_id: 'msg_1' }])
  })

  it('does nothing when no signup campaign is live', async () => {
    tables.voucher_campaigns[0].is_active = false
    const res = await post(welcome)
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ issued: false })
    expect(send).not.toHaveBeenCalled()
  })

  it('keeps the voucher when the email fails, and sends it on the next visit', async () => {
    send.mockResolvedValueOnce({ ok: false, id: null })
    expect(await (await post(welcome)).json()).toEqual({ issued: true })
    expect(tables.voucher_email_logs).toMatchObject([{ status: 'failed' }])
    await post(welcome)
    expect(tables.vouchers).toHaveLength(1)
    expect(tables.voucher_email_logs).toMatchObject([{ status: 'sent' }])
  })

  it('does not hand out another after an owner deletes the first', async () => {
    await post(welcome)
    tables.vouchers = []
    expect(await (await post(welcome)).json()).toEqual({ issued: false })
    expect(tables.vouchers).toEqual([])
  })

  it('tries another code when one is already taken', async () => {
    codeClashes = 1
    expect(await (await post(welcome)).json()).toEqual({ issued: true })
    expect(tables.vouchers).toHaveLength(1)
  })

  it('never rewards an account older than a week, or older than the campaign', async () => {
    user!.created_at = ago(8 * DAY)
    expect(await (await post(welcome)).json()).toEqual({ issued: false })
    user!.created_at = ago(2 * DAY); tables.voucher_campaigns[0].created_at = ago(DAY)
    expect(await (await post(welcome)).json()).toEqual({ issued: false })
  })

  it('stays calm when the voucher tables are unavailable', async () => {
    brokenTable = 'vouchers'
    expect(await (await post(welcome)).json()).toEqual({ issued: false })
  })
})

describe('GET /api/vouchers/my', () => {
  it('needs a signed-in customer', async () => {
    user = null
    expect((await get()).status).toBe(401)
  })

  it('groups this customer\'s vouchers and adds up paid savings only', async () => {
    user!.created_at = ago(90 * DAY)
    const v = (id: string, over: Row = {}) => ({
      id, code: CODE, campaign_id: 'c1', assigned_user_id: 'u1', status: 'active', valid_from: ago(DAY), expires_at: ago(-9 * DAY), max_uses: 1, uses_count: 0, ...over,
    })
    tables.vouchers = [v('a'), v('b', { valid_from: ago(-DAY) }), v('c', { uses_count: 1 }), v('d', { expires_at: ago(1) }), v('other', { assigned_user_id: 'u2' }), v('archived', { uses_count: 1, status: 'revoked', deleted_at: ago(1) })]
    tables.voucher_redemptions = [
      { user_id: 'u1', state: 'redeemed', discount_pence: 500 }, { user_id: 'u1', state: 'redeemed', discount_pence: 250 },
      { user_id: 'u1', state: 'refunded', discount_pence: 900 }, { user_id: 'u2', state: 'redeemed', discount_pence: 900 },
    ]
    const wallet = await (await get()).json()
    expect(wallet).toMatchObject({ available: [{ id: 'a' }], upcoming: [{ id: 'b' }], used: [{ id: 'c' }], expired: [{ id: 'd' }], totalSavedPence: 750 })
    expect([wallet.available.length, wallet.used.length]).toEqual([1, 1])
    expect(JSON.stringify(wallet)).not.toContain('Internal name')
  })

  it('shows a brand-new customer their welcome voucher on the first visit', async () => {
    expect((await (await get()).json()).available).toMatchObject([{ title: '£5 OFF', usesRemaining: 1 }])
  })

  it('reports a database fault as a 500', async () => {
    brokenTable = 'voucher_redemptions'
    expect((await get()).status).toBe(500)
  })
})

describe('POST /api/vouchers/claim', () => {
  it('needs a signed-in customer', async () => {
    user = null
    expect((await post(claim, { code: CODE })).status).toBe(401)
    expect(rpcs).toEqual([])
  })

  it('claims a typed code, hyphens and all', async () => {
    const res = await post(claim, { code: '0000-0000-0018' })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ claimed: true, code: CODE })
    expect(rpcs).toEqual(['begin_voucher_attempt', 'claim_voucher', 'clear_voucher_attempt'])
  })

  it('stops a typo at the check digit, before the database', async () => {
    for (const code of ['0000-0000-0019', '123', null, 12]) {
      const res = await post(claim, { code })
      expect(res.status).toBe(422)
      expect(await res.json()).toMatchObject({ reason: 'invalid_code' })
    }
    expect(rpcs).toEqual([])
  })

  it('counts unknown and other people\'s codes towards the limit', async () => {
    for (const [state, reason] of [['VC001', 'not_found'], ['VC009', 'wrong_account']]) {
      claimError = state; rpcs = []
      expect(await (await post(claim, { code: CODE })).json()).toMatchObject({ reason })
      expect(rpcs).not.toContain('clear_voucher_attempt')
    }
  })

  it('tells a spent voucher from one held by a checkout, and counts neither', async () => {
    claimError = 'VC006'
    tables.vouchers = [{ id: 'v', code: CODE, uses_count: 0, max_uses: 1 }]
    expect(await (await post(claim, { code: CODE })).json()).toMatchObject({ reason: 'in_use' })
    tables.vouchers[0].uses_count = 1
    expect(await (await post(claim, { code: CODE })).json()).toMatchObject({ reason: 'used_up' })
    expect(rpcs.filter((r) => r === 'clear_voucher_attempt')).toHaveLength(2)
  })

  it('answers 429 once blocked, without trying the claim', async () => {
    blocked = true
    const res = await post(claim, { code: CODE })
    expect(res.status).toBe(429)
    expect(res.headers.get('Retry-After')).toBe('600')
    expect(rpcs).not.toContain('claim_voucher')
  })
})
