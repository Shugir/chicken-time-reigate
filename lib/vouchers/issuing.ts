// What staff ask for when they issue vouchers: checking the request, and the batch export.
// Pure and shared by the Issue screen and its API; lib/vouchers/issuing-server.ts does the work.

import { londonToday, isYmd } from '@/lib/reports/periods'
import { BOM, csvCell } from '@/lib/reports/doc'
import { isUuid } from './campaign'
import { formatVoucherCode } from './code'

export const SEGMENTS = [
  { id: 'all', label: 'All customers', hint: 'Everyone with a confirmed account' },
  { id: 'lapsed_30', label: 'Lapsed 30+ days', hint: 'Have ordered, but not in the last 30 days' },
  { id: 'vip_5', label: 'VIP 5+ orders', hint: 'Five or more orders' },
  { id: 'no_orders', label: 'Signed up without ordering', hint: 'Have an account but no orders yet' },
] as const
export type Segment = (typeof SEGMENTS)[number]['id']
export const isSegment = (v: unknown): v is Segment => SEGMENTS.some((s) => s.id === v)

export const MAX_PRINT_CODES = 5000
export type Delivery = 'wallet' | 'email' | 'print'

export interface IssueRequest {
  /** Chosen by the browser, so sending the same request twice makes one batch. */
  id: string
  name: string
  source: { type: 'campaign' | 'booklet'; id: string }
  target:
    | { type: 'customer'; userId: string }
    | { type: 'segment'; segment: Segment }
    | { type: 'print'; quantity: number; maxUses: number }
  delivery: Delivery
  /** London calendar days, both included. A booklet has no last day: each of its vouchers sets its own. */
  validFrom: string
  validUntil: string | null
}

const whole = (v: unknown, max: number): v is number => Number.isInteger(v) && (v as number) >= 1 && (v as number) <= max

export function checkIssueRequest(body: Record<string, unknown>, now: Date): { ok: true; value: IssueRequest } | { ok: false; error: string } {
  const no = (error: string) => ({ ok: false as const, error })
  const { id, delivery, validFrom, validUntil } = body
  if (!isUuid(id)) return no('That request is not valid. Refresh the page and try again.')
  const name = typeof body.name === 'string' ? body.name.trim() : ''
  if (!name || name.length > 80) return no('Give the batch a name of up to 80 characters.')

  const source = body.source as { type?: unknown; id?: unknown } | null | undefined
  const type = source?.type
  if ((type !== 'campaign' && type !== 'booklet') || !isUuid(source?.id)) return no('Choose a campaign or a booklet.')

  const asked = body.target as Record<string, unknown> | null | undefined
  let target: IssueRequest['target']
  if (asked?.type === 'customer') {
    if (!isUuid(asked.userId)) return no('Choose a customer.')
    target = { type: 'customer', userId: asked.userId }
  } else if (asked?.type === 'segment') {
    if (!isSegment(asked.segment)) return no('Choose a group of customers.')
    target = { type: 'segment', segment: asked.segment }
  } else if (asked?.type === 'print') {
    if (!whole(asked.quantity, MAX_PRINT_CODES)) return no(`Enter between 1 and ${MAX_PRINT_CODES.toLocaleString('en-GB')} codes.`)
    if (!whole(asked.maxUses, 1000)) return no('Enter between 1 and 1,000 uses per code.')
    target = { type: 'print', quantity: asked.quantity, maxUses: asked.maxUses }
  } else {
    return no('Choose who the vouchers are for.')
  }

  if (delivery !== 'wallet' && delivery !== 'email' && delivery !== 'print') return no('Choose how the vouchers are delivered.')
  if ((target.type === 'print') !== (delivery === 'print')) return no('Printed vouchers have no owner, so they cannot go to a wallet or by email.')

  const today = londonToday(now)
  const lastYear = Number(today.slice(0, 4)) + 2
  const value: Omit<IssueRequest, 'validFrom' | 'validUntil'> = { id, name, source: { type, id: source.id }, target, delivery }
  if (type === 'booklet') {
    if (!isYmd(validFrom)) return no('Enter the first day of the booklet.')
    if (validFrom < today) return no('The first day is in the past.')
    if (Number(validFrom.slice(0, 4)) > lastYear) return no('Booklets can start up to two years ahead.')
    return { ok: true, value: { ...value, validFrom, validUntil: null } }
  }
  if (!isYmd(validFrom) || !isYmd(validUntil)) return no('Enter the first and last day the vouchers can be used.')
  if (validUntil < validFrom) return no('The last day cannot be before the first.')
  if (validUntil < today) return no('The last day is in the past.')
  if (Number(validUntil.slice(0, 4)) > lastYear) return no('Vouchers can last up to two years.')
  return { ok: true, value: { ...value, validFrom, validUntil } }
}

export interface BatchSummary {
  id: string
  batch_name: string
  issuance_mode: 'signup_auto' | 'single_customer' | 'bulk_segment' | 'anonymous_print'
  booklet_id: string | null
  offer_name: string
  created_at: string
  issued: number
  redeemed: number
  revoked: number
  emails_sent: number
  emails_unsent: number
  emails_failed: number
  /** Handed to the mail provider with no answer back. Retried only while a repeat is detectable. */
  emails_unconfirmed: number
}

export interface ExportRow {
  code: string
  offer: string
  title: string
  status: string
  uses: number
  max_uses: number
  valid_from: string
  expires_at: string
  customer_name: string | null
  customer_email: string | null
}

const ukDay = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { timeZone: 'Europe/London' })

export function batchCsv(rows: ExportRow[]): string {
  const line = (cells: (string | number | null)[]) => cells.map((c) => csvCell(c)).join(',')
  return BOM + [
    line(['Code', 'Campaign', 'Ticket title', 'Status', 'Uses', 'Max uses', 'Valid from', 'Valid until', 'Customer', 'Email']),
    // With its hyphens a code stays text; bare digits would open in Excel as 4.82911E+11.
    ...rows.map((r) => line([
      formatVoucherCode(r.code), r.offer, r.title, r.status, r.uses, r.max_uses, ukDay(r.valid_from), ukDay(r.expires_at), r.customer_name, r.customer_email,
    ])),
  ].join('\r\n')
}
