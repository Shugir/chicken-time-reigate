// UK VAT display. Menu prices and Stripe charges are VAT-inclusive: VAT is only ever
// *shown* (the portion already inside a total), never added on top.

export const VAT_NUMBER_MAX = 20

export interface VatSettings {
  show_vat?: boolean | null
  vat_rate?: number | string | null
  vat_number?: string | null
}

/** What to print. null means VAT is hidden everywhere (toggle off or a broken rate). */
export interface VatDisplay {
  rate: number
  number: string | null
}

export function vatDisplay(s: VatSettings | null | undefined): VatDisplay | null {
  if (s?.show_vat !== true) return null
  const rate = Number(s.vat_rate)
  if (!Number.isFinite(rate) || rate < 0 || rate > 100) return null
  return { rate, number: s.vat_number?.trim() || null }
}

/** VAT inside a VAT-inclusive gross, in whole pence. */
export function includedVatPence(grossPence: number, rate: number): number {
  if (!(rate > 0) || !(grossPence > 0)) return 0
  return Math.round((grossPence * rate) / (100 + rate))
}

/** "20" or "12.5": no trailing zeros from Postgres numeric. */
export const formatVatRate = (rate: number) => String(Math.round(rate * 100) / 100)

export interface VatBreakdown {
  /** `Includes VAT (20%)` */
  label: string
  vatPence: number
  netPence: number
  /** `VAT No: GB…`, or null when no number is set. */
  numberLine: string | null
}

export function vatBreakdown(vat: VatDisplay | null, grossPence: number): VatBreakdown | null {
  if (!vat) return null
  const gross = Math.max(0, Math.round(grossPence))
  const vatPence = includedVatPence(gross, vat.rate)
  return {
    label: `Includes VAT (${formatVatRate(vat.rate)}%)`,
    vatPence,
    netPence: gross - vatPence,
    numberLine: vat.number ? `VAT No: ${vat.number}` : null,
  }
}

/** Same, from a pounds amount (orders store GBP numerics). */
export const vatBreakdownGbp = (vat: VatDisplay | null, gbp: number | string) =>
  vatBreakdown(vat, Math.round(Number(gbp) * 100))

export const penceToGbp = (p: number) => `£${(p / 100).toFixed(2)}`

/** Settings form: trimmed, inner whitespace collapsed; '' means no number. */
export function cleanVatNumber(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ')
}
