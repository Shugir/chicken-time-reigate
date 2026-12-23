// What deleting a voucher, batch, booklet or campaign will do, in words for the confirmation.
// Pure and safe in the browser. The database decides and counts: delete_voucher_record.

export const DELETE_KINDS = ['voucher', 'batch', 'booklet', 'campaign'] as const
export type DeleteKind = (typeof DELETE_KINDS)[number]
export const isDeleteKind = (value: unknown): value is DeleteKind => DELETE_KINDS.some((k) => k === value)

export interface DeleteResult {
  /** Something in it was used on an order, so the record is hidden and kept, not removed. */
  archived: boolean
  deleted_codes: number
  archived_codes: number
  deleted_batches: number
  archived_batches: number
  /** Booklets a campaign is taken out of, and how many of those that switches off. */
  booklets: number
  booklets_switched_off: number
}
export type DeleteBlock = 'in_checkout' | 'signup_offer'
export interface DeletePreview extends DeleteResult { blocked: DeleteBlock | null }

const count = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en-GB')} ${n === 1 ? one : many}`

export function blockedMessage(kind: DeleteKind, block: DeleteBlock): string {
  if (block === 'signup_offer') {
    return kind === 'batch'
      ? 'These are the codes of the live Signup Welcome Offer. Switch the offer off or choose another campaign for it first.'
      : 'This campaign is the live Signup Welcome Offer. Switch the offer off or choose another campaign for it first.'
  }
  return kind === 'voucher'
    ? 'Voucher is currently in an active checkout — wait or revoke instead.'
    : `A voucher from this ${kind} is currently in an active checkout — wait up to 35 minutes and try again.`
}

/** The confirmation, one sentence per line. */
export function deleteSummary(kind: DeleteKind, p: DeleteResult): string[] {
  const lines: string[] = []
  if (kind === 'voucher') {
    lines.push(p.archived
      ? 'This voucher was used on an order, so it is archived instead of wiped. It stops working and disappears from here, and the order keeps its record.'
      : 'This unused code is permanently removed and stops working straight away.')
  } else {
    const batches = kind === 'batch' ? 0 : p.deleted_batches
    lines.push(p.deleted_codes || batches
      ? `${count(p.deleted_codes, 'unused code')}${batches ? ` and ${count(batches, 'batch', 'batches')}` : ''} will be permanently removed, including any already printed or emailed.`
      : 'There are no unused codes to remove.')
    if (p.archived) {
      lines.push(`${p.archived_codes ? `${count(p.archived_codes, 'code')} used on past orders` : 'Its past order records'} will be archived, not wiped. The ${kind} disappears from here, and orders and analytics keep their history.`)
    }
    if (p.booklets) {
      lines.push(`It is also taken out of ${count(p.booklets, 'booklet')}.${p.booklets_switched_off ? ` ${count(p.booklets_switched_off, 'booklet')} will be switched off, with fewer than 2 vouchers left.` : ''}`)
    }
  }
  lines.push('This cannot be undone.')
  return lines
}
