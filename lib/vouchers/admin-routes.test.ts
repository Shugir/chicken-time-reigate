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
vi.mock('@/lib/email', () => ({ sendVoucherEmail: vi.fn(), sendBookletEmail: vi.fn() }))
vi.mock('@/lib/marketing-settings-server', () => ({ getStoreBasics: async () => ({ store_address: '1 High St', contact_phone: null, logo_url: null }) }))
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
import * as printRoute from '@/app/api/admin/vouchers/batches/[id]/print/route'
import * as booklets from '@/app/api/admin/vouchers/booklets/route'
import * as booklet from '@/app/api/admin/vouchers/booklets/[id]/route'
import * as analytics from '@/app/api/admin/vouchers/analytics/route'
import * as audience from '@/app/api/admin/vouchers/audience/route'
import * as lookup from '@/app/api/admin/vouchers/lookup/route'
import * as voucher from '@/app/api/admin/vouchers/[code]/route'
import * as oneBatch from '@/app/api/admin/vouchers/batches/[id]/route'
import * as deletePreview from '@/app/api/admin/vouchers/delete-preview/route'

import { blockedMessage, deleteSummary } from './deletion'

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
  const handlers = Object.entries({ campaigns, campaign, signup, batches, send: sendRoute, revoke, export: exportRoute, print: printRoute, booklets, booklet, analytics, audience, lookup, voucher, oneBatch, deletePreview })
    .flatMap(([name, route]) => Object.entries(route).filter(([, h]) => typeof h === 'function').map(([method, h]) => [`${method} ${name}`, h] as const))

  it('covers every route', () => expect(handlers).toHaveLength(24))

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
    rpcAnswers.voucher_find_customers = () => ({ data: [{ user_id: 'a' }, { user_id: 'b' }, { user_id: 'c' }] })
    tableAnswers.customer_marketing_preferences = { data: [
      { user_id: 'b', marketing_email_opt_in: true, marketing_unsubscribed_at: null },
      { user_id: 'c', marketing_email_opt_in: false, marketing_unsubscribed_at: '2026-12-01' },
    ] }
    const { customers } = await (await call(audience.POST, { body: { q: 'jane' } })).json()
    expect(customers).toEqual([
      { user_id: 'a', email_opt_in: false, email_unsubscribed: false },
      { user_id: 'b', email_opt_in: true, email_unsubscribed: false },
      { user_id: 'c', email_opt_in: false, email_unsubscribed: true },
    ])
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

  it('emails one chosen customer, and says why when they have unsubscribed', async () => {
    const one = { ...issue, target: { type: 'customer', userId: ID } }
    rpcAnswers.issue_voucher_batch = (args) => ({ data: args })
    expect((await call(batches.POST, { body: one })).status).toBe(201)
    expect(argsOf('issue_voucher_batch')[0]).toMatchObject({ p_mode: 'single_customer', p_user_id: ID, p_email: true })
    rpcAnswers.issue_voucher_batch = () => ({ error: { code: 'VA005' } })
    const refused = await call(batches.POST, { body: one })
    expect([refused.status, (await refused.json()).error]).toEqual([422, expect.stringMatching(/has unsubscribed/)])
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

describe('booklets', () => {
  const slot = { campaign_id: ID, label: 'WEEK 1', start_offset_days: 0, duration_days: 7 }
  const input = { title: 'Winter', theme_key: 'brand_red', is_active: true, slots: [slot, { ...slot, label: null, start_offset_days: 7 }] }
  const request = { ...issue, source: { type: 'booklet', id: ID }, validFrom: new Date(Date.now() + 86_400_000).toISOString().slice(0, 10), validUntil: undefined }
  beforeEach(() => { tableAnswers.voucher_booklet_slots = { data: [slot, { ...slot, label: null, start_offset_days: 7 }] } })

  it('lists them with their vouchers in order', async () => {
    tableAnswers.voucher_booklets = { data: [{ id: ID, voucher_booklet_slots: [{ ...slot, slot_order: 2 }, { ...slot, slot_order: 1 }], voucher_batches: [{ count: 3 }] }] }
    const [first] = (await (await call(booklets.GET)).json()).booklets
    expect(first).toMatchObject({ id: ID, batches: 3, slots: [{ slot_order: 1 }, { slot_order: 2 }] })
  })

  it('saves the booklet and its vouchers in one database call', async () => {
    rpcAnswers.save_voucher_booklet = () => ({ data: ID })
    expect((await call(booklets.POST, { body: input })).status).toBe(201)
    expect((await call(booklet.PATCH, { params: { id: ID }, body: input })).status).toBe(200)
    expect(argsOf('save_voucher_booklet').map((a) => a.p_id)).toEqual([null, ID])
    expect(argsOf('save_voucher_booklet')[0]).toMatchObject({ p_booklet: { title: 'Winter' }, p_slots: input.slots })

    const bad = await call(booklets.POST, { body: { ...input, slots: [slot] } })
    expect([bad.status, (await bad.json()).field]).toEqual([400, 'slots'])
    rpcAnswers.save_voucher_booklet = () => ({ data: null })
    expect((await call(booklet.PATCH, { params: { id: ID }, body: input })).status).toBe(404)
    rpcAnswers.save_voucher_booklet = () => ({ error: { code: '23503' } })
    expect((await call(booklets.POST, { body: input })).status).toBe(400)
  })

  it('switches one off alone', async () => {
    tableAnswers.voucher_booklets = { data: { id: ID } }
    expect((await call(booklet.PATCH, { params: { id: ID }, body: { is_active: false } })).status).toBe(200)
    expect(rpcs).toEqual([])
  })

  it('issues one code per voucher per customer, each with its own dates', async () => {
    rpcAnswers.voucher_segment_counts = () => ({ data: { customers: 10, emailable: 1 } })
    expect((await call(batches.POST, { body: request })).status).toBe(201)
    const [args] = argsOf('issue_voucher_batch')
    expect(args).toMatchObject({ p_booklet_id: ID, p_campaign_id: null, p_email: true })
    expect(new Set(args.p_codes as string[]).size).toBeGreaterThanOrEqual(20)
    const [one, two] = args.p_offers as { slot_label: string | null; valid_from: string; expires_at: string }[]
    expect([one.slot_label, two.slot_label]).toEqual(['WEEK 1', null])
    expect(Date.parse(one.expires_at)).toBeLessThan(Date.parse(two.valid_from))
  })

  it('limits a print run by codes, and explains a booklet that cannot be issued', async () => {
    const print = (quantity: number) => call(batches.POST, { body: { ...request, delivery: 'print', target: { type: 'print', quantity, maxUses: 1 } } })
    const tooMany = await print(2501)
    expect([tooMany.status, (await tooMany.json()).error]).toEqual([400, expect.stringContaining('2,500')])
    expect((await print(2500)).status).toBe(201)
    expect(argsOf('issue_voucher_batch')[0].p_codes).toHaveLength(5000)
    for (const [code, message] of [['VA004', /campaigns in that booklet/], ['VA006', /booklet is switched off/]] as const) {
      rpcAnswers.issue_voucher_batch = () => ({ error: { code } })
      const res = await print(1)
      expect([res.status, (await res.json()).error]).toEqual([409, expect.stringMatching(message)])
    }
    // Deleting a campaign can leave a booklet with one voucher, or none.
    for (const left of [[slot], []]) {
      tableAnswers.voucher_booklet_slots = { data: left }
      expect((await print(1)).status).toBe(409)
    }
  })
})

describe('deleting', () => {
  const routes = [
    ['voucher', voucher.DELETE, { code: '0000-0000-0018' }, CODE], ['batch', oneBatch.DELETE, { id: ID }, ID],
    ['booklet', booklet.DELETE, { id: ID }, ID], ['campaign', campaign.DELETE, { id: ID }, ID],
  ] as const
  const removed = { archived: false, deleted_codes: 3, archived_codes: 0, deleted_batches: 1, archived_batches: 0, booklets: 0, booklets_switched_off: 0 }
  const previewOf = (kind: string, ref: string) => call(deletePreview.GET, { url: `http://x/?kind=${kind}&ref=${ref}` })
  const as = (role: UserPermissions['role']) => { perms = { email: 'x@x', role, permissions: ['Vouchers'], isOwner: role === 'owner' } }
  beforeEach(() => { rpcAnswers.delete_voucher_record = () => ({ data: removed }); as('owner') })

  it.each(routes)('%s: refuses a manager who holds the Vouchers permission, without touching the database', async (kind, handler, params, ref) => {
    for (const role of ['manager', 'staff', 'kitchen', 'driver'] as const) {
      as(role)
      expect((await call(handler, { params })).status).toBe(403)
      expect((await previewOf(kind, ref)).status).toBe(403)
    }
    expect([rpcs, queries]).toEqual([[], []])
  })

  it.each(routes)('%s: an owner or admin deletes it in one database call', async (kind, handler, params, ref) => {
    for (const role of ['owner', 'admin'] as const) {
      as(role)
      const res = await call(handler, { params })
      expect([res.status, await res.json()]).toEqual([200, removed])
    }
    expect(argsOf('delete_voucher_record')).toEqual(Array(2).fill({ p_kind: kind, p_ref: ref, p_preview: false }))
    expect(queries).toEqual([])
  })

  it.each(routes)('%s: passes on that used records were archived', async (_kind, handler, params) => {
    rpcAnswers.delete_voucher_record = () => ({ data: { ...removed, archived: true, archived_codes: 1 } })
    expect(await (await call(handler, { params })).json()).toMatchObject({ archived: true, archived_codes: 1 })
  })

  it.each(routes)('%s: refuses while a checkout holds a voucher, and when it is gone', async (kind, handler, params) => {
    rpcAnswers.delete_voucher_record = () => ({ error: { code: 'VA008' } })
    const held = await call(handler, { params })
    expect([held.status, (await held.json()).error]).toEqual([409, expect.stringContaining('currently in an active checkout')])
    if (kind === 'voucher') expect(blockedMessage(kind, 'in_checkout')).toBe('Voucher is currently in an active checkout — wait or revoke instead.')
    rpcAnswers.delete_voucher_record = () => ({ data: null })
    expect((await call(handler, { params })).status).toBe(404)
    rpcAnswers.delete_voucher_record = () => ({ error: { code: 'XX000' } })
    expect((await call(handler, { params })).status).toBe(500)
  })

  it('protects the live signup offer, and says what to do first', async () => {
    rpcAnswers.delete_voucher_record = () => ({ error: { code: 'VA009' } })
    const res = await call(campaign.DELETE, { params: { id: ID } })
    expect([res.status, (await res.json()).error]).toEqual([409, expect.stringMatching(/Signup Welcome Offer. Switch the offer off or choose another/)])
  })

  it('previews without deleting, and refuses a malformed request', async () => {
    expect((await previewOf('batch', ID)).status).toBe(200)
    expect(argsOf('delete_voucher_record')).toEqual([{ p_kind: 'batch', p_ref: ID, p_preview: true }])
    expect((await previewOf('order', ID)).status).toBe(400)
    expect((await previewOf('batch', 'x')).status).toBe(404)
    expect((await call(voucher.DELETE, { params: { code: '123' } })).status).toBe(404)
    expect(rpcs).toHaveLength(1)
  })

  it('says what is removed and what is archived', () => {
    expect(deleteSummary('campaign', { ...removed, deleted_codes: 1200, deleted_batches: 2, booklets: 2, booklets_switched_off: 1 })).toEqual([
      '1,200 unused codes and 2 batches will be permanently removed, including any already printed or emailed.',
      'It is also taken out of 2 booklets. 1 booklet will be switched off, with fewer than 2 vouchers left.', 'This cannot be undone.',
    ])
    expect(deleteSummary('batch', { ...removed, archived: true, archived_codes: 1 })).toEqual([
      '3 unused codes will be permanently removed, including any already printed or emailed.',
      '1 code used on past orders will be archived, not wiped. The batch disappears from here, and orders and analytics keep their history.', 'This cannot be undone.',
    ])
    expect(deleteSummary('voucher', { ...removed, archived: true })[0]).toMatch(/archived instead of wiped/)
  })
})

describe('printing', () => {
  it('lays a print batch out, and refuses what cannot be printed', async () => {
    rpcAnswers.voucher_batch_summaries = () => ({ data: [{ ...batch, issuance_mode: 'anonymous_print', revoked: 0 }] })
    rpcAnswers.voucher_batch_print = () => ({ data: { batch_name: 'Winter', issuance_mode: 'anonymous_print', booklet: null, left_out: 2, vouchers: [
      { code: CODE, group_id: null, slot_label: null, valid_from: '2026-12-22', expires_at: '2027-01-31', customer_name: null, campaign: { ...rules, applicable_deal_ids: [], applicable_item_ids: [], stackable: true } }] } })
    const res = await call(printRoute.GET, { params: { id: ID } })
    expect(await res.json()).toMatchObject({ name: 'Winter', leftOut: 2, sheets: [{ strips: [{ code: CODE }] }], shop: { address: '1 High St' } })

    rpcAnswers.voucher_batch_summaries = () => ({ data: [{ ...batch, revoked: 0 }] })
    expect((await call(printRoute.GET, { params: { id: ID } })).status).toBe(409)
    expect((await call(printRoute.GET, { params: { id: 'x' } })).status).toBe(404)
  })
})

describe('analytics', () => {
  it('asks for the chosen period only', async () => {
    const none = { orders: 0, revenue_pence: 0 }
    rpcAnswers.voucher_analytics = () => ({ data: { channels: [], top: [], orders: { voucher: none, regular: none } } })
    expect(await (await call(analytics.GET, { url: 'http://x/?range=all' })).json()).toMatchObject({ range: 'all', total: { issued: 0 } })
    await call(analytics.GET)
    expect(argsOf('voucher_analytics').map((a) => a.p_from)).toEqual([null, expect.stringMatching(/T/)])
    expect((await call(analytics.GET, { url: 'http://x/?range=1y' })).status).toBe(400)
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
