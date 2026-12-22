import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import type { UserPermissions } from '@/lib/get-user-permissions'

// The admin voucher routes with the database scripted per call. The functions they call are
// tested for real in supabase/tests/voucher_admin.sql.
const ID = '11111111-1111-4111-8111-111111111111'
const CODE = '000000000018'
type Answer = { data?: unknown; error?: { code: string } | null; count?: number | null }
let perms: UserPermissions | null
let rpcs: [string, Record<string, unknown>][]
let rpcAnswers: Record<string, (args: Record<string, unknown>) => Answer>
let queries: { table: string; calls: [string, ...unknown[]][] }[]
let tableAnswers: Record<string, Answer>

vi.mock('@/lib/get-user-permissions', async (original) => ({
  ...(await original<typeof import('@/lib/get-user-permissions')>()), getUserPermissions: async () => perms,
}))
vi.mock('@/lib/email', () => ({ sendVoucherEmail: vi.fn() }))
vi.mock('@/lib/supabase-admin', () => ({
  supabaseAdmin: {
    from(table: string) {
      const calls: [string, ...unknown[]][] = []
      queries.push({ table, calls })
      const q: Record<string, unknown> = {}
      for (const m of ['select', 'eq', 'neq', 'in', 'order', 'limit', 'insert', 'update', 'delete', 'single', 'maybeSingle', 'is']) {
        q[m] = (...args: unknown[]) => { calls.push([m, ...args]); return q }
      }
      q.then = (resolve: (a: Answer) => unknown) => resolve({ data: null, error: null, ...tableAnswers[table] })
      return q
    },
    rpc(fn: string, args: Record<string, unknown>) {
      rpcs.push([fn, args])
      const answer = Promise.resolve({ data: null, error: null, ...rpcAnswers[fn]?.(args) })
      return Object.assign(answer, { single: () => answer })
    },
  },
}))

import * as campaigns from '@/app/api/admin/vouchers/campaigns/route'
import * as campaign from '@/app/api/admin/vouchers/campaigns/[id]/route'
import * as signup from '@/app/api/admin/vouchers/campaigns/signup/route'
import * as batches from '@/app/api/admin/vouchers/batches/route'
import * as sendRoute from '@/app/api/admin/vouchers/batches/[id]/send/route'
import * as revoke from '@/app/api/admin/vouchers/batches/[id]/revoke/route'
import * as exportRoute from '@/app/api/admin/vouchers/batches/[id]/export/route'
import * as audience from '@/app/api/admin/vouchers/audience/route'
import * as lookup from '@/app/api/admin/vouchers/lookup/route'
import * as voucher from '@/app/api/admin/vouchers/[code]/route'

type Handler = (request: NextRequest, context: { params: Promise<never> }) => Promise<Response>
const call = (handler: unknown, { body, params = {}, url = 'http://x/' }: { body?: unknown; params?: object; url?: string } = {}) =>
  (handler as Handler)(
    new NextRequest(url, body === undefined ? {} : { method: 'POST', body: JSON.stringify(body) }),
    { params: Promise.resolve(params as never) },
  )
const argsOf = (fn: string) => rpcs.filter(([name]) => name === fn).map(([, args]) => args)

const rules = {
  name: 'Autumn', customer_title: '£5 OFF', offer_type: 'fixed_cart', discount_pence: 500, min_order_pence: 0,
  order_channel: 'all', valid_days_of_week: [1], default_max_uses: 1,
}
const batch = { id: ID, batch_name: 'Winter', issuance_mode: 'bulk_segment', issued: 3 }
const issue = {
  id: ID, name: 'Winter', source: { type: 'campaign', id: ID }, target: { type: 'segment', segment: 'lapsed_30' },
  delivery: 'email', validFrom: '2020-01-01', validUntil: new Date(Date.now() + 86_400_000 * 5).toISOString().slice(0, 10),
}

beforeEach(() => {
  perms = { email: 'm@x', userId: 'staff-1', role: 'staff', permissions: ['Vouchers'], isOwner: false }
  rpcs = []; queries = []; tableAnswers = {}
  rpcAnswers = { voucher_batch_summaries: () => ({ data: [batch] }) }
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('who may use the voucher admin', () => {
  const handlers = Object.entries({ campaigns, campaign, signup, batches, send: sendRoute, revoke, export: exportRoute, audience, lookup, voucher })
    .flatMap(([name, route]) => Object.entries(route).filter(([, h]) => typeof h === 'function').map(([method, h]) => [`${method} ${name}`, h] as const))

  it('covers every route', () => expect(handlers).toHaveLength(15))

  it.each(handlers)('%s refuses visitors and staff without the permission, before touching the database', async (_name, handler) => {
    perms = null
    expect((await call(handler)).status).toBe(401)
    perms = { email: 'k@x', role: 'staff', permissions: ['Kitchen', 'Promotions', 'Marketing'], isOwner: false }
    expect((await call(handler)).status).toBe(403)
    expect([rpcs, queries]).toEqual([[], []])
  })

  it('lets an owner in without the permission', async () => {
    perms = { email: 'o@x', role: 'owner', permissions: [], isOwner: true }
    expect((await call(batches.GET)).status).toBe(200)
  })
})

describe('campaigns', () => {
  it('creates one, and points at the field that is wrong', async () => {
    tableAnswers.voucher_campaigns = { data: { id: ID } }
    expect((await call(campaigns.POST, { body: { ...rules, is_signup_offer: true } })).status).toBe(201)
    const inserted = queries[0].calls.find(([m]) => m === 'insert')![1]
    expect(inserted).toMatchObject({ discount_pence: 500 })
    expect(inserted).not.toHaveProperty('is_signup_offer')

    const bad = await call(campaigns.POST, { body: { ...rules, discount_pence: 0 } })
    expect([bad.status, (await bad.json()).field]).toEqual([400, 'discount_pence'])
  })

  it('switches off with one field, without needing the rules', async () => {
    tableAnswers.voucher_campaigns = { data: { id: ID, vouchers: [{ count: 7 }] } }
    const res = await call(campaign.PATCH, { params: { id: ID }, body: { is_active: false } })
    expect((await res.json()).campaign).toEqual({ id: ID, issued: 7 })
    expect(queries[0].calls[0]).toEqual(['update', { is_active: false }])
  })

  it('will not switch a retired signup offer back on while another is live', async () => {
    tableAnswers.voucher_campaigns = { error: { code: '23505' } }
    const res = await call(campaign.PATCH, { params: { id: ID }, body: { is_active: true } })
    expect(res.status).toBe(409)
    expect((await res.json()).error).toMatch(/signup welcome offer/)
  })

  it('will not delete one that has issued codes', async () => {
    tableAnswers.voucher_campaigns = { error: { code: '23503' } }
    expect((await call(campaign.DELETE, { params: { id: ID } })).status).toBe(409)
  })

  it('swaps the signup offer in one database call', async () => {
    expect((await call(signup.PUT, { body: { campaign_id: ID } })).status).toBe(200)
    expect((await call(signup.PUT, { body: { campaign_id: null } })).status).toBe(200)
    expect(argsOf('set_signup_offer')).toEqual([{ p_campaign_id: ID }, { p_campaign_id: null }])
    // A missing id must not be read as "remove the offer".
    expect((await call(signup.PUT, { body: {} })).status).toBe(400)
    rpcAnswers.set_signup_offer = () => ({ error: { code: '23505' } })
    expect((await call(signup.PUT, { body: { campaign_id: ID } })).status).toBe(409)
    rpcAnswers.set_signup_offer = () => ({ error: { code: 'VA004' } })
    expect((await call(signup.PUT, { body: { campaign_id: ID } })).status).toBe(409)
  })
})

describe('issuing', () => {
  it('counts a segment, and refuses an unknown one', async () => {
    rpcAnswers.voucher_segment_counts = () => ({ data: { customers: 142, emailable: 89 } })
    const res = await call(audience.GET, { url: 'http://x/?segment=vip_5' })
    expect(await res.json()).toEqual({ customers: 142, emailable: 89 })
    expect(argsOf('voucher_segment_counts')).toEqual([{ p_segment: 'vip_5' }])
    expect((await call(audience.GET, { url: 'http://x/?segment=everyone' })).status).toBe(400)
  })

  it('says which of the customers found may be emailed', async () => {
    rpcAnswers.voucher_find_customers = () => ({ data: [{ user_id: 'a' }, { user_id: 'b' }] })
    tableAnswers.customer_marketing_preferences = { data: [{ user_id: 'b' }] }
    const { customers } = await (await call(audience.POST, { body: { q: 'jane' } })).json()
    expect(customers).toEqual([{ user_id: 'a', email_opt_in: false }, { user_id: 'b', email_opt_in: true }])
    expect(queries[0].calls).toEqual(expect.arrayContaining([['eq', 'marketing_email_opt_in', true], ['is', 'marketing_unsubscribed_at', null]]))
  })

  it('will not start an email batch nobody opted in to, but issues to wallets as before', async () => {
    rpcAnswers.voucher_segment_counts = () => ({ data: { customers: 3, emailable: 0 } })
    rpcAnswers.issue_voucher_batch = (args) => (args.p_email ? { error: { code: 'VA005' } } : { data: args })
    const refused = await call(batches.POST, { body: issue })
    expect(refused.status).toBe(422)
    expect((await refused.json()).error).toMatch(/opted in/)
    expect((await call(batches.POST, { body: { ...issue, delivery: 'wallet' } })).status).toBe(201)
    const wallet = argsOf('issue_voucher_batch')[1]
    expect(wallet).toMatchObject({ p_email: false, p_segment: 'lapsed_30' })
    expect((wallet.p_codes as string[]).length).toBeGreaterThanOrEqual(3)
  })

  it('issues to a segment with enough distinct codes, crediting the member of staff', async () => {
    rpcAnswers.voucher_segment_counts = () => ({ data: { customers: 3, emailable: 1 } })
    expect((await call(batches.POST, { body: issue })).status).toBe(201)
    const [args] = argsOf('issue_voucher_batch')
    expect(args).toMatchObject({ p_id: ID, p_mode: 'bulk_segment', p_segment: 'lapsed_30', p_email: true, p_admin_id: 'staff-1', p_max_uses: null, p_quantity: null })
    expect(new Set(args.p_codes as string[]).size).toBeGreaterThanOrEqual(3)
  })

  it('counts again when the segment grew in between', async () => {
    let people = 3
    rpcAnswers.voucher_segment_counts = () => ({ data: { customers: people, emailable: 1 } })
    rpcAnswers.issue_voucher_batch = (args) => (people === 3 ? ((people = 40), { error: { code: 'VA001' } }) : { data: args })
    expect((await call(batches.POST, { body: issue })).status).toBe(201)
    expect((argsOf('issue_voucher_batch')[1].p_codes as string[]).length).toBeGreaterThanOrEqual(40)
  })

  it('explains an empty segment and a campaign that was switched off', async () => {
    rpcAnswers.voucher_segment_counts = () => ({ data: { customers: 0, emailable: 0 } })
    rpcAnswers.issue_voucher_batch = () => ({ error: { code: 'VA002' } })
    expect((await call(batches.POST, { body: issue })).status).toBe(422)
    rpcAnswers.issue_voucher_batch = () => ({ error: { code: 'VA004' } })
    expect((await call(batches.POST, { body: issue })).status).toBe(409)
  })

  it('issues a print run with its own use limit and no emails', async () => {
    await call(batches.POST, { body: { ...issue, target: { type: 'print', quantity: 25, maxUses: 4 }, delivery: 'print' } })
    const [args] = argsOf('issue_voucher_batch')
    expect(args).toMatchObject({ p_mode: 'anonymous_print', p_quantity: 25, p_max_uses: 4, p_email: false, p_user_id: null })
    expect(args.p_codes).toHaveLength(25)
  })
})

describe('batches', () => {
  it('revokes every code that is not already revoked, in that batch only', async () => {
    tableAnswers.vouchers = { count: 12 }
    const res = await call(revoke.POST, { params: { id: ID } })
    expect(await res.json()).toMatchObject({ revoked: 12 })
    expect(queries).toEqual([{ table: 'vouchers', calls: [['update', { status: 'revoked' }, { count: 'exact' }], ['eq', 'batch_id', ID], ['neq', 'status', 'revoked']] }])
  })

  it('does not revoke a batch it cannot find', async () => {
    rpcAnswers.voucher_batch_summaries = () => ({ data: [] })
    expect((await call(revoke.POST, { params: { id: ID } })).status).toBe(404)
    expect((await call(revoke.POST, { params: { id: 'all' } })).status).toBe(404)
    expect(queries).toEqual([])
  })

  it('starts a sending pass, and carries one on', async () => {
    rpcAnswers.claim_voucher_emails = () => ({ data: [] })
    const { run, taken } = await (await call(sendRoute.POST, { params: { id: ID }, body: {} })).json()
    expect([taken, Number.isNaN(Date.parse(run))]).toEqual([0, false])
    await call(sendRoute.POST, { params: { id: ID }, body: { run } })
    expect(argsOf('claim_voucher_emails').map((a) => a.p_run)).toEqual([run, run])
  })

  it('leaves welcome emails to the signup flow', async () => {
    rpcAnswers.voucher_batch_summaries = () => ({ data: [{ ...batch, issuance_mode: 'signup_auto' }] })
    expect((await call(sendRoute.POST, { params: { id: ID }, body: {} })).status).toBe(409)
    expect(argsOf('claim_voucher_emails')).toEqual([])
  })

  it('downloads as a CSV file, with formulas defused', async () => {
    rpcAnswers.voucher_batch_export = () => ({ data: [{ code: CODE, offer: 'A', title: 'T', status: 'active', uses: 0, max_uses: 1, valid_from: '2026-12-22', expires_at: '2027-01-31', customer_name: '=1+1', customer_email: null }] })
    const res = await call(exportRoute.GET, { params: { id: ID } })
    expect(res.headers.get('content-disposition')).toMatch(/^attachment; filename="vouchers-11111111\.csv"$/)
    expect(await res.text()).toContain(",'=1+1,")
  })
})

describe('code inspector', () => {
  const searches = async (q: string) => { rpcs = []; queries = []; await call(lookup.POST, { body: { q } }); return { rpcs, tables: queries.map((x) => x.table) } }

  it('recognises a code with or without hyphens, a phone number and an email', async () => {
    for (const q of [CODE, '0000-0000-0018', ' 0000 0000 0018 ']) {
      expect(await searches(q)).toEqual({ rpcs: [], tables: ['vouchers'] })
      expect(queries[0].calls).toContainEqual(['eq', 'code', CODE])
    }
    for (const q of ['07700 900123', '+44 7700 900123']) {
      expect((await searches(q)).rpcs[0]).toEqual(['voucher_find_customers', { p_phone_digits: '7700900123' }])
      // Also what that number spent as a guest.
      expect(queries.find((x) => x.table === 'voucher_redemptions')?.calls).toContainEqual(['eq', 'phone_key', '+447700900123'])
    }
    expect((await searches('jane@example.com')).rpcs[0]).toEqual(['voucher_find_customers', { p_text: 'jane@example.com' }])
    expect((await call(lookup.POST, { body: { q: 'ja' } })).status).toBe(400)
  })

  it('runs a known override and returns the voucher as it now is', async () => {
    tableAnswers.vouchers = { data: { code: CODE, assigned_user_id: null } }
    for (const action of ['extend', 'add_use', 'pause', 'resume', 'revoke']) {
      const res = await call(voucher.PATCH, { params: { code: '0000-0000-0018' }, body: { action } })
      expect((await res.json()).voucher.code).toBe(CODE)
    }
    expect(argsOf('adjust_voucher')).toHaveLength(5)
    expect(argsOf('adjust_voucher')[0]).toEqual({ p_code: CODE, p_action: 'extend' })
  })

  it('refuses anything else', async () => {
    expect((await call(voucher.PATCH, { params: { code: CODE }, body: { action: 'delete' } })).status).toBe(400)
    expect((await call(voucher.PATCH, { params: { code: '000000000019' }, body: { action: 'pause' } })).status).toBe(404)
    expect(rpcs).toEqual([])
    rpcAnswers.adjust_voucher = () => ({ error: { code: 'VA003' } })
    expect((await call(voucher.PATCH, { params: { code: CODE }, body: { action: 'resume' } })).status).toBe(409)
  })

  it('hides database detail behind a plain error', async () => {
    rpcAnswers.adjust_voucher = () => ({ error: { code: '42P01' } })
    const res = await call(voucher.PATCH, { params: { code: CODE }, body: { action: 'pause' } })
    expect([res.status, await res.json()]).toEqual([500, { error: 'Something went wrong. Please try again.' }])
  })
})
