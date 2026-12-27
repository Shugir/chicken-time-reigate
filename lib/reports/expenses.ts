// Shop expenses: validation, money parsing, totals and CSV. Pure, shared by the API and the page.

import { includedVatPence } from '@/lib/vat'
import { csvCell } from './doc'

export const EXPENSE_CATEGORIES = [
  { id: 'food_stock', label: 'Food & stock' },
  { id: 'packaging', label: 'Packaging' },
  { id: 'rent_rates', label: 'Rent & rates' },
  { id: 'utilities', label: 'Utilities' },
  { id: 'staff_wages', label: 'Staff wages' },
  { id: 'driver_payouts', label: 'Driver payouts' },
  { id: 'marketing', label: 'Marketing' },
  { id: 'equipment_maintenance', label: 'Equipment & maintenance' },
  { id: 'delivery_platform', label: 'Delivery platform fees' },
  { id: 'software_fees', label: 'Software & subscriptions' },
  { id: 'other', label: 'Other' },
] as const
export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number]['id']

export const PAYMENT_METHODS = [
  { id: 'bank_transfer', label: 'Bank transfer' },
  { id: 'card', label: 'Card' },
  { id: 'cash', label: 'Cash' },
  { id: 'direct_debit', label: 'Direct debit' },
  { id: 'other', label: 'Other' },
] as const
export type PaymentMethod = (typeof PAYMENT_METHODS)[number]['id']

/** UK standard rate, used only to suggest input VAT. Staff can override it per invoice. */
export const INPUT_VAT_RATE = 20

export const LIMITS = { description: 200, supplier: 120, reference: 80, notes: 1000 } as const
/** £1,000,000 — a typo guard, not a business rule. */
export const MAX_AMOUNT_PENCE = 100_000_000

export interface Expense {
  id: string
  expense_date: string
  category: ExpenseCategory
  description: string
  supplier: string | null
  amount_pence: number
  vat_reclaimable: boolean
  vat_pence: number
  payment_method: PaymentMethod
  reference: string | null
  notes: string | null
  created_by: string | null
  created_at: string
  updated_at: string
}
export type ExpenseInput = Pick<Expense,
  'expense_date' | 'category' | 'description' | 'supplier' | 'amount_pence' | 'vat_reclaimable' | 'vat_pence' | 'payment_method' | 'reference' | 'notes'>

const labelOf = <T extends readonly { id: string; label: string }[]>(list: T, id: string) =>
  list.find((x) => x.id === id)?.label ?? id
export const categoryLabel = (id: string) => labelOf(EXPENSE_CATEGORIES, id)
export const paymentMethodLabel = (id: string) => labelOf(PAYMENT_METHODS, id)
export const isCategory = (v: unknown): v is ExpenseCategory => EXPENSE_CATEGORIES.some((c) => c.id === v)
export const isPaymentMethod = (v: unknown): v is PaymentMethod => PAYMENT_METHODS.some((m) => m.id === v)

/** "£1,234.50", "12.5", "12" → integer pence. null for anything else (no rounding guesses). */
export function poundsToPence(raw: string): number | null {
  const s = raw.trim().replace(/^£/, '').replace(/,/g, '')
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null
  const [whole, frac = ''] = s.split('.')
  return Number(whole) * 100 + Number(frac.padEnd(2, '0'))
}

export const penceToPounds = (p: number) => (p / 100).toFixed(2)

/** The VAT already inside a VAT-inclusive invoice at the standard rate. */
export const suggestInputVat = (grossPence: number) => includedVatPence(grossPence, INPUT_VAT_RATE)

const YMD = /^\d{4}-\d{2}-\d{2}$/
const isRealDate = (s: string) => YMD.test(s) && new Date(`${s}T00:00:00Z`).toISOString().startsWith(s)

type Result = { ok: true; value: ExpenseInput } | { ok: false; error: string }

function optionalText(v: unknown, max: number, name: string): { ok: true; value: string | null } | { ok: false; error: string } {
  if (v === undefined || v === null) return { ok: true, value: null }
  if (typeof v !== 'string') return { ok: false, error: `${name} must be text.` }
  const t = v.trim()
  if (t.length > max) return { ok: false, error: `${name} must be ${max} characters or fewer.` }
  return { ok: true, value: t || null }
}

/** Validates a create/update body. Amounts arrive as integer pence. */
export function parseExpense(body: unknown): Result {
  if (!body || typeof body !== 'object') return { ok: false, error: 'Invalid request body.' }
  const b = body as Record<string, unknown>

  if (typeof b.expense_date !== 'string' || !isRealDate(b.expense_date)) return { ok: false, error: 'Date must be a real date (YYYY-MM-DD).' }
  if (!isCategory(b.category)) return { ok: false, error: 'Choose a category.' }
  if (!isPaymentMethod(b.payment_method)) return { ok: false, error: 'Choose a payment method.' }

  const description = typeof b.description === 'string' ? b.description.trim() : ''
  if (!description) return { ok: false, error: 'Description is required.' }
  if (description.length > LIMITS.description) return { ok: false, error: `Description must be ${LIMITS.description} characters or fewer.` }

  const amount = b.amount_pence
  if (!Number.isInteger(amount) || (amount as number) <= 0) return { ok: false, error: 'Amount must be more than £0.00.' }
  if ((amount as number) > MAX_AMOUNT_PENCE) return { ok: false, error: 'Amount is too large.' }

  const reclaimable = b.vat_reclaimable === true
  const vat = b.vat_pence === undefined || b.vat_pence === null ? 0 : b.vat_pence
  if (!Number.isInteger(vat) || (vat as number) < 0) return { ok: false, error: 'VAT must be £0.00 or more.' }
  if (!reclaimable && vat !== 0) return { ok: false, error: 'VAT can only be recorded when it is reclaimable.' }
  if ((vat as number) > (amount as number)) return { ok: false, error: 'VAT cannot be more than the amount paid.' }

  const supplier = optionalText(b.supplier, LIMITS.supplier, 'Supplier')
  if (!supplier.ok) return supplier
  const reference = optionalText(b.reference, LIMITS.reference, 'Reference')
  if (!reference.ok) return reference
  const notes = optionalText(b.notes, LIMITS.notes, 'Notes')
  if (!notes.ok) return notes

  return {
    ok: true,
    value: {
      expense_date: b.expense_date,
      category: b.category,
      description,
      supplier: supplier.value,
      amount_pence: amount as number,
      vat_reclaimable: reclaimable,
      vat_pence: vat as number,
      payment_method: b.payment_method,
      reference: reference.value,
      notes: notes.value,
    },
  }
}

export interface ExpenseTotals { grossPence: number; vatPence: number; netPence: number; count: number }

/** What the shop bears. As in Profit & Loss, only a VAT-registered shop gets input VAT back. */
const costPence = (r: Pick<Expense, 'amount_pence' | 'vat_pence'>, vatRegistered: boolean) => r.amount_pence - (vatRegistered ? r.vat_pence : 0)

export function expenseTotals(rows: Pick<Expense, 'amount_pence' | 'vat_pence'>[], vatRegistered = true): ExpenseTotals {
  const grossPence = rows.reduce((s, r) => s + r.amount_pence, 0)
  const vatPence = rows.reduce((s, r) => s + r.vat_pence, 0)
  return { grossPence, vatPence, netPence: rows.reduce((s, r) => s + costPence(r, vatRegistered), 0), count: rows.length }
}

/** Case-insensitive match on supplier, description or reference. */
export function matchesSearch(row: Pick<Expense, 'supplier' | 'description' | 'reference'>, q: string): boolean {
  const needle = q.trim().toLowerCase()
  if (!needle) return true
  return [row.supplier, row.description, row.reference].some((f) => f?.toLowerCase().includes(needle))
}

export function expensesCsv(rows: Expense[], vatRegistered = true): string {
  const header = ['Date', 'Category', 'Description', 'Supplier', 'Gross (GBP)', 'VAT reclaimable', 'Input VAT (GBP)', vatRegistered ? 'Net (GBP)' : 'Cost (GBP)', 'Payment method', 'Reference', 'Notes']
  const lines = rows.map((r) => [
    r.expense_date, categoryLabel(r.category), r.description, r.supplier,
    penceToPounds(r.amount_pence), r.vat_reclaimable ? 'Yes' : 'No', penceToPounds(r.vat_pence),
    penceToPounds(costPence(r, vatRegistered)), paymentMethodLabel(r.payment_method), r.reference, r.notes,
  ].map((v) => csvCell(v)).join(','))
  return [header.join(','), ...lines].join('\r\n')
}
