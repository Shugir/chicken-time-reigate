import { describe, expect, it } from 'vitest'
import { STARTER_FAQS, faqsToInsert, resolvePublicFaqs, validateFaqInput, validateReorder, type MarketingFaq } from './faqs'

const row = (over: Partial<MarketingFaq>): MarketingFaq => ({
  id: 'a', question: 'Q?', answer: 'A.', sort_order: 0, is_published: true, ...over,
})

describe('validateFaqInput', () => {
  it('requires question and answer on create and trims them', () => {
    expect(validateFaqInput({ question: ' Q? ', answer: ' A. ' }, false)).toEqual({ ok: true, patch: { question: 'Q?', answer: 'A.' } })
    expect(validateFaqInput({ question: 'Q?' }, false)).toEqual({ ok: false, error: 'Answer is required' })
  })

  it('rejects blank text, unknown keys and non-boolean publish', () => {
    expect(validateFaqInput({ question: '  ', answer: 'A' }, false).ok).toBe(false)
    expect(validateFaqInput({ question: 'Q', answer: 'A', sort_order: 3 }, false)).toEqual({ ok: false, error: 'Unknown field: sort_order' })
    expect(validateFaqInput({ is_published: 'yes' }, true).ok).toBe(false)
  })

  it('accepts a partial update and refuses an empty one', () => {
    expect(validateFaqInput({ is_published: false }, true)).toEqual({ ok: true, patch: { is_published: false } })
    expect(validateFaqInput({}, true)).toEqual({ ok: false, error: 'Nothing to save' })
  })

  it('enforces length limits', () => {
    expect(validateFaqInput({ question: 'x'.repeat(201), answer: 'A' }, false).ok).toBe(false)
  })
})

describe('validateReorder', () => {
  it('needs every id exactly once', () => {
    expect(validateReorder({ ids: ['b', 'a'] }, ['a', 'b'])).toEqual({ ok: true, ids: ['b', 'a'] })
    expect(validateReorder({ ids: ['a'] }, ['a', 'b']).ok).toBe(false)
    expect(validateReorder({ ids: ['a', 'a'] }, ['a', 'b']).ok).toBe(false)
    expect(validateReorder({ ids: 'a' }, ['a']).ok).toBe(false)
  })
})

describe('faqsToInsert', () => {
  it('adds five unpublished starter drafts to an empty list', () => {
    const out = faqsToInsert(STARTER_FAQS, [], false)
    expect(out).toHaveLength(5)
    expect(out.map((f) => f.sort_order)).toEqual([0, 1, 2, 3, 4])
    expect(out.every((f) => !f.is_published)).toBe(true)
  })

  it('never duplicates an existing question and appends after the last one', () => {
    const existing = [{ question: '  do you deliver in REIGATE and redhill? ', sort_order: 7 }]
    const out = faqsToInsert(STARTER_FAQS, existing, false)
    expect(out).toHaveLength(4)
    expect(out[0].sort_order).toBe(8)
  })

  it('starter drafts carry no phone numbers or street addresses', () => {
    const text = STARTER_FAQS.map((f) => `${f.question} ${f.answer}`).join(' ')
    expect(text).not.toMatch(/\d{4,}/)
    expect(text).not.toMatch(/High Street/i)
  })
})

describe('resolvePublicFaqs', () => {
  const legacy = [{ question: 'Old?', answer: 'Old.' }]

  it('falls back to the legacy list while the table is empty', () => {
    expect(resolvePublicFaqs([], legacy)).toEqual(legacy)
    expect(resolvePublicFaqs(null, legacy)).toEqual(legacy)
  })

  it('uses only published rows, in sort order, once the table has rows', () => {
    const rows = [
      row({ id: '1', question: 'Second?', sort_order: 2 }),
      row({ id: '2', question: 'First?', sort_order: 1 }),
      row({ id: '3', question: 'Hidden?', is_published: false }),
    ]
    expect(resolvePublicFaqs(rows, legacy).map((f) => f.question)).toEqual(['First?', 'Second?'])
  })

  it('shows nothing when every row is unpublished (legacy does not come back)', () => {
    expect(resolvePublicFaqs([row({ is_published: false })], legacy)).toEqual([])
  })
})
