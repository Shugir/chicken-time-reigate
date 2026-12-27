import { describe, it, expect } from 'vitest'
import {
  expenseTotals, expensesCsv, matchesSearch, parseExpense, penceToPounds, poundsToPence, suggestInputVat, type Expense,
} from './expenses'

const valid = {
  expense_date: '2026-12-01', category: 'food_stock', description: 'Weekly chicken', supplier: 'Booker',
  amount_pence: 12000, vat_reclaimable: true, vat_pence: 2000, payment_method: 'card', reference: 'INV-9', notes: null,
}

describe('poundsToPence', () => {
  it('converts GBP text to exact integer pence', () => {
    expect(poundsToPence('12.50')).toBe(1250)
    expect(poundsToPence('£1,234.5')).toBe(123450)
    expect(poundsToPence(' 7 ')).toBe(700)
    expect(poundsToPence('0.1')).toBe(10)
    // Floating point would give 1004.9999…; string maths never rounds.
    expect(poundsToPence('10.05')).toBe(1005)
  })
  it('rejects anything that is not a plain amount', () => {
    for (const bad of ['', 'abc', '1.234', '-5', '1e3', '12.', '£']) expect(poundsToPence(bad)).toBeNull()
  })
  it('round-trips with penceToPounds', () => {
    expect(penceToPounds(1005)).toBe('10.05')
    expect(poundsToPence(penceToPounds(99999))).toBe(99999)
  })
})

describe('suggestInputVat', () => {
  it('is the 20% VAT already inside a gross amount', () => {
    expect(suggestInputVat(12000)).toBe(2000)
    expect(suggestInputVat(1000)).toBe(167)
    expect(suggestInputVat(0)).toBe(0)
  })
})

describe('parseExpense', () => {
  it('accepts a full valid expense and trims text', () => {
    const r = parseExpense({ ...valid, description: '  Weekly chicken  ', supplier: '  ', reference: ' INV-9 ' })
    expect(r).toEqual({ ok: true, value: { ...valid, supplier: null, reference: 'INV-9' } })
  })

  it.each([
    [{ amount_pence: 0 }, 'Amount must be more than £0.00.'],
    [{ amount_pence: 12.5 }, 'Amount must be more than £0.00.'],
    [{ amount_pence: '1200' }, 'Amount must be more than £0.00.'],
    [{ vat_pence: -1 }, 'VAT must be £0.00 or more.'],
    [{ vat_pence: 1.5 }, 'VAT must be £0.00 or more.'],
    [{ vat_pence: 12001 }, 'VAT cannot be more than the amount paid.'],
    [{ vat_reclaimable: false, vat_pence: 100 }, 'VAT can only be recorded when it is reclaimable.'],
    [{ expense_date: '2026-02-30' }, 'Date must be a real date (YYYY-MM-DD).'],
    [{ category: 'beer' }, 'Choose a category.'],
    [{ payment_method: 'cheque' }, 'Choose a payment method.'],
    [{ description: '   ' }, 'Description is required.'],
    [{ description: 'x'.repeat(201) }, 'Description must be 200 characters or fewer.'],
    [{ notes: 5 }, 'Notes must be text.'],
  ])('rejects %j', (patch, error) => {
    expect(parseExpense({ ...valid, ...patch })).toEqual({ ok: false, error })
  })

  it('defaults VAT to zero when not reclaimable', () => {
    const r = parseExpense({ ...valid, vat_reclaimable: false, vat_pence: undefined })
    expect(r.ok && r.value.vat_pence).toBe(0)
  })

  it('rejects a missing body', () => {
    expect(parseExpense(null).ok).toBe(false)
  })
})

const row = (p: Partial<Expense>): Expense => ({
  id: 'e1', expense_date: '2026-12-01', category: 'food_stock', description: 'Chicken', supplier: 'Booker',
  amount_pence: 1200, vat_reclaimable: true, vat_pence: 200, payment_method: 'card', reference: null, notes: null,
  created_by: null, created_at: '', updated_at: '', ...p,
})

describe('totals, search and CSV', () => {
  it('sums gross, VAT, net and count', () => {
    expect(expenseTotals([row({}), row({ amount_pence: 500, vat_pence: 0, vat_reclaimable: false })]))
      .toEqual({ grossPence: 1700, vatPence: 200, netPence: 1500, count: 2 })
    expect(expenseTotals([])).toEqual({ grossPence: 0, vatPence: 0, netPence: 0, count: 0 })
  })

  it('a shop that is not VAT registered bears the whole invoice, as in Profit & Loss', () => {
    expect(expenseTotals([row({})], false)).toEqual({ grossPence: 1200, vatPence: 200, netPence: 1200, count: 1 })
    const [header, line] = expensesCsv([row({})], false).split('\r\n')
    expect(header).toContain('Input VAT (GBP),Cost (GBP),')
    expect(line).toContain(',2.00,12.00,Card,')
  })

  it('searches supplier, description and reference case-insensitively', () => {
    const r = row({ reference: 'INV-77' })
    expect(matchesSearch(r, 'book')).toBe(true)
    expect(matchesSearch(r, 'CHICK')).toBe(true)
    expect(matchesSearch(r, 'inv-77')).toBe(true)
    expect(matchesSearch(r, 'tesco')).toBe(false)
    expect(matchesSearch(r, '  ')).toBe(true)
  })

  it('exports quoted CSV with labels and GBP amounts, neutralising formulas', () => {
    const csv = expensesCsv([row({ description: 'Oil, 20L "bulk"', notes: '=HYPERLINK("x")' })])
    const [header, line] = csv.split('\r\n')
    expect(header).toBe('Date,Category,Description,Supplier,Gross (GBP),VAT reclaimable,Input VAT (GBP),Net (GBP),Payment method,Reference,Notes')
    expect(line).toBe(`2026-12-01,Food & stock,"Oil, 20L ""bulk""",Booker,12.00,Yes,2.00,10.00,Card,,"'=HYPERLINK(""x"")"`)
  })
})
