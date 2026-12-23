// Turns an issued batch into A5 sheets of tear-off strips. Pure; the print page loads the batch.

import QRCode from 'qrcode'
import type { CampaignInput } from './campaign'
import { STANDARD_TERMS, toStrip, type BookletCover, type Strip } from './booklet'
import type { BatchSummary } from './issuing'

/** What the voucher_batch_print function returns. */
export interface PrintBatch {
  batch_name: string
  issuance_mode: BatchSummary['issuance_mode']
  booklet: BookletCover | null
  /** Codes that no longer work for whoever is handed the paper. */
  left_out: number
  vouchers: {
    code: string
    group_id: string | null
    slot_label: string | null
    valid_from: string
    expires_at: string
    customer_name: string | null
    campaign: CampaignInput
  }[]
}

export interface Sheet {
  cover: BookletCover
  firstName: string | null
  strips: Strip[]
  /** How many strips the sheet is divided into: more than it holds on the last sheet of a print batch. */
  perSheet: number
}

export interface ShopDetails { address: string | null; phone: string | null; logoUrl: string | null }
/** What the print page is given. */
export interface PrintJob { name: string; leftOut: number; sheets: Sheet[]; shop: ShopDetails }

const STRIPS_PER_SHEET = 4
const PERSONAL_TERMS = 'These vouchers are saved to your account: sign in when you order.'

/** Booklets always; single campaigns only as an ownerless print batch, which can share a sheet. */
export const isPrintable = (b: Pick<BatchSummary, 'booklet_id' | 'issuance_mode' | 'issued' | 'revoked'>) =>
  (!!b.booklet_id || b.issuance_mode === 'anonymous_print') && b.issued > b.revoked

export function toSheets(batch: PrintBatch): Sheet[] {
  const strip = (v: PrintBatch['vouchers'][number]) =>
    toStrip(v.campaign, { code: v.code, label: v.slot_label, validFrom: v.valid_from, expiresAt: v.expires_at })

  const { booklet } = batch
  if (!booklet) {
    const title = batch.vouchers[0]?.campaign.customer_title ?? ''
    const cover = { title, subtitle: null, headline_savings_text: null, theme_key: 'brand_red', footer_terms: STANDARD_TERMS }
    return Array.from({ length: Math.ceil(batch.vouchers.length / STRIPS_PER_SHEET) }, (_, i) => ({
      cover, firstName: null, perSheet: STRIPS_PER_SHEET,
      strips: batch.vouchers.slice(i * STRIPS_PER_SHEET, (i + 1) * STRIPS_PER_SHEET).map(strip),
    }))
  }

  const groups = new Map<string | null, PrintBatch['vouchers']>()
  for (const v of batch.vouchers) groups.set(v.group_id, [...(groups.get(v.group_id) ?? []), v])
  const personal = batch.issuance_mode !== 'anonymous_print'
  const footer_terms = [booklet.footer_terms ?? STANDARD_TERMS, personal && PERSONAL_TERMS].filter(Boolean).join(' ')
  return [...groups.values()].map((vouchers) => ({
    cover: { ...booklet, footer_terms }, firstName: vouchers[0].customer_name?.trim().split(/\s+/)[0] || null, strips: vouchers.map(strip),
    perSheet: Math.max(2, vouchers.length),
  }))
}

/** A QR code (error correction M) as one SVG path on a `size` by `size` grid, without its quiet zone. */
export function qrPath(text: string): { size: number; path: string } {
  const { size, data } = QRCode.create(text, { errorCorrectionLevel: 'M' }).modules
  let path = ''
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (!data[y * size + x]) continue
      const from = x
      while (x < size && data[y * size + x]) x++
      path += `M${from} ${y}h${x - from}v1H${from}z`
    }
  }
  return { size, path }
}
