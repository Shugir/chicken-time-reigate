import { beforeEach, describe, expect, it, vi } from 'vitest'

// The dispatcher against a small email log. Which rows may be taken is decided by the
// claim_voucher_emails function, tested for real in supabase/tests/voucher_admin.sql;
// the stand-in below keeps only its rule that sent, in-flight and already-tried rows are not.
interface Log { id: string; user_id: string; recipient_email: string; status: string; first_attempt_at: string | null; last_attempt_at: string | null; provider_message_id?: string }
let logs: Log[]
let clock: number
let brokenVouchers: boolean
let brokenUpdate: boolean
const send = vi.fn()
const tick = () => new Date((clock += 1000)).toISOString()

vi.mock('@/lib/email', () => ({ sendVoucherEmail: (...args: unknown[]) => send(...args) }))
vi.mock('@/lib/supabase-admin', () => ({
  supabaseAdmin: {
    async rpc(fn: string, args: { p_run: string; p_limit: number; p_ids: string[] }) {
      if (fn === 'voucher_find_customers') return { data: args.p_ids.map((id) => ({ user_id: id, full_name: `Name ${id}` })), error: null }
      const at = tick()
      const taken = logs.filter((l) => ['queued', 'failed'].includes(l.status) && (!l.last_attempt_at || l.last_attempt_at < args.p_run)).slice(0, args.p_limit)
      taken.forEach((l) => Object.assign(l, { status: 'sending', last_attempt_at: at, first_attempt_at: l.first_attempt_at ?? at }))
      return { data: taken.map((l) => ({ ...l })), error: null }
    },
    from: (table: string) => table === 'vouchers'
      ? { select: () => ({ eq: () => ({ in: async (_: string, ids: string[]) => brokenVouchers
          ? { data: null, error: { code: 'XX000' } }
          : { data: ids.filter((id) => id !== 'gone').map((id) => ({ code: '000000000018', assigned_user_id: id, expires_at: '2027-01-01T00:00:00Z', voucher_campaigns: { customer_title: '£5 OFF', customer_subtitle: null, min_order_pence: 0 } })), error: null } }) }) }
      : { update: (patch: Partial<Log>) => ({ eq: (_: string, id: string) => ({ eq: async (_k: string, status: string) => {
          if (brokenUpdate) return { error: { code: 'XX000' } }
          logs.filter((l) => l.id === id && l.status === status).forEach((l) => Object.assign(l, patch))
          return { error: null }
        } }) }) },
  },
}))

import { dispatchBatchEmails } from './dispatch'

/** What the browser does: one run, called until nothing is left. */
async function pass() {
  const run = tick()
  const total = { sent: 0, failed: 0, dryRun: false }
  for (;;) {
    const r = await dispatchBatchEmails('b1', run, 0)
    if (r.taken === 0) return total
    total.sent += r.sent; total.failed += r.failed; total.dryRun ||= r.dryRun
  }
}
const recipients = () => send.mock.calls.map((c) => c[0])
const statuses = () => logs.map((l) => l.status)

beforeEach(() => {
  clock = Date.parse('2026-12-22T12:00:00Z')
  brokenVouchers = brokenUpdate = false
  logs = ['u1', 'u2', 'u3'].map((u) => ({ id: `log-${u}`, user_id: u, recipient_email: `${u}@example.com`, status: 'queued', first_attempt_at: null, last_attempt_at: null }))
  send.mockReset().mockResolvedValue({ ok: true, id: 'msg' })
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('dispatchBatchEmails', () => {
  it('emails everyone once, personally, however often it is asked', async () => {
    expect(await pass()).toMatchObject({ sent: 3, failed: 0 })
    expect(await pass()).toMatchObject({ sent: 0 })
    expect(recipients()).toEqual(['u1@example.com', 'u2@example.com', 'u3@example.com'])
    expect(send.mock.calls[0]).toEqual(['u1@example.com', expect.objectContaining({ userId: 'u1', name: 'Name u1', title: '£5 OFF' }), 'voucher-email/log-u1'])
    expect(logs[0]).toMatchObject({ status: 'sent', provider_message_id: 'msg' })
  })

  it('works through more than one chunk', async () => {
    logs = Array.from({ length: 45 }, (_, i) => ({ ...logs[0], id: `log-${i}`, user_id: `u${i}`, recipient_email: `u${i}@example.com` }))
    expect(await pass()).toMatchObject({ sent: 45 })
    expect(new Set(recipients()).size).toBe(45)
  })

  it('a resumed batch retries only what failed, with the same key', async () => {
    send.mockImplementation(async (to: string) => (to.startsWith('u2') ? { ok: false, id: null, uncertain: false } : { ok: true, id: 'msg' }))
    expect(await pass()).toMatchObject({ sent: 2, failed: 1 })
    expect(statuses()).toEqual(['sent', 'failed', 'sent'])
    send.mockClear().mockResolvedValue({ ok: true, id: 'msg' })
    expect(await pass()).toMatchObject({ sent: 1 })
    expect(send.mock.calls.map((c) => [c[0], c[2]])).toEqual([['u2@example.com', 'voucher-email/log-u2']])
  })

  it('never treats an unanswered send as safe to repeat', async () => {
    send.mockResolvedValueOnce({ ok: false, id: null, uncertain: true })
    await pass()
    expect(statuses()).toEqual(['sending', 'sent', 'sent'])
  })

  it('keeps that caution when the repeat of an unanswered send is refused', async () => {
    const first = '2026-12-22T11:00:00.000Z'
    logs = [{ ...logs[0], status: 'failed', first_attempt_at: first }]
    send.mockResolvedValue({ ok: false, id: null, uncertain: false })
    await pass()
    expect(logs[0]).toMatchObject({ status: 'sending', first_attempt_at: first })
  })

  it('leaves the row in doubt when the result cannot be saved', async () => {
    brokenUpdate = true
    await pass()
    expect(statuses()).toEqual(['sending', 'sending', 'sending'])
    brokenUpdate = false
    send.mockClear()
    await pass()
    expect(send).not.toHaveBeenCalled()
  })

  it('a dry run leaves every email unsent, and says so', async () => {
    send.mockResolvedValue({ ok: false, id: null, dryRun: true })
    expect(await pass()).toEqual({ sent: 0, failed: 0, dryRun: true })
    expect(statuses()).toEqual(['queued', 'queued', 'queued'])
    send.mockResolvedValue({ ok: true, id: 'msg' })
    expect(await pass()).toMatchObject({ sent: 3 })
  })

  it('hands the rows back when it cannot read the vouchers', async () => {
    brokenVouchers = true
    await expect(pass()).rejects.toMatchObject({ code: 'XX000' })
    expect(send).not.toHaveBeenCalled()
    expect(statuses()).toEqual(['queued', 'queued', 'queued'])
  })
})
