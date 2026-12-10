/**
 * Managed FAQs (marketing_faqs): validation, ordering and the starter drafts.
 *
 * Pure: no Supabase. The admin routes and the storefront readers share these so
 * "valid FAQ" means one thing everywhere.
 */
import type { FaqItem } from '@/lib/marketing-settings'

export interface MarketingFaq {
  id:           string
  question:     string
  answer:       string
  sort_order:   number
  is_published: boolean
}

export const FAQ_QUESTION_MAX = 200
export const FAQ_ANSWER_MAX = 1500

export type FaqPatchResult =
  | { ok: true; patch: Partial<Pick<MarketingFaq, 'question' | 'answer' | 'is_published'>> }
  | { ok: false; error: string }

/**
 * Validates a create (`partial: false`, question and answer required) or an
 * update (`partial: true`, any subset). Unknown keys are rejected so a typo
 * fails loudly.
 */
export function validateFaqInput(body: unknown, partial: boolean): FaqPatchResult {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { ok: false, error: 'Invalid body' }
  const raw = body as Record<string, unknown>
  for (const key of Object.keys(raw)) {
    if (!['question', 'answer', 'is_published'].includes(key)) return { ok: false, error: `Unknown field: ${key}` }
  }

  const patch: Partial<Pick<MarketingFaq, 'question' | 'answer' | 'is_published'>> = {}
  for (const [key, max, label] of [['question', FAQ_QUESTION_MAX, 'Question'], ['answer', FAQ_ANSWER_MAX, 'Answer']] as const) {
    if (!(key in raw)) {
      if (!partial) return { ok: false, error: `${label} is required` }
      continue
    }
    const value = raw[key]
    if (typeof value !== 'string' || !value.trim()) return { ok: false, error: `${label} cannot be empty` }
    if (value.trim().length > max) return { ok: false, error: `${label} must be ${max} characters or fewer` }
    patch[key] = value.trim()
  }
  if ('is_published' in raw) {
    if (typeof raw.is_published !== 'boolean') return { ok: false, error: 'Published must be on or off' }
    patch.is_published = raw.is_published
  }
  if (Object.keys(patch).length === 0) return { ok: false, error: 'Nothing to save' }
  return { ok: true, patch }
}

/** A reorder body must name every FAQ exactly once. */
export function validateReorder(body: unknown, existingIds: string[]): { ok: true; ids: string[] } | { ok: false; error: string } {
  const ids = (body as { ids?: unknown } | null)?.ids
  if (!Array.isArray(ids) || ids.some((id) => typeof id !== 'string')) return { ok: false, error: 'ids must be a list of FAQ ids' }
  const unique = new Set(ids as string[])
  if (unique.size !== ids.length || unique.size !== existingIds.length || existingIds.some((id) => !unique.has(id))) {
    return { ok: false, error: 'The list changed since it was loaded; reload and try again' }
  }
  return { ok: true, ids: ids as string[] }
}

/**
 * Five editable drafts for a Reigate takeaway. They describe how to find the
 * facts (opening hours, address, allergens) rather than inventing them, and
 * they are inserted unpublished so nothing goes live unchecked.
 */
export const STARTER_FAQS: ReadonlyArray<Pick<MarketingFaq, 'question' | 'answer'>> = [
  {
    question: 'Do you deliver in Reigate and Redhill?',
    answer: 'Yes. We deliver across Reigate and nearby areas. Enter your postcode at checkout to see whether we deliver to you and the delivery fee.',
  },
  {
    question: 'What are your opening hours?',
    answer: 'Our current opening hours are shown on the Contact page and at checkout. Online ordering is only available while the shop is open.',
  },
  {
    question: 'Can I order online for collection?',
    answer: 'Yes. Choose collection at checkout, pay online, and we will have your order ready to pick up from the shop.',
  },
  {
    question: 'Do you have allergen information?',
    answer: 'Yes. See our Allergens page for allergen details on every item, and tell our staff about any allergy before you order. We cannot guarantee any item is free from allergens.',
  },
  {
    question: 'Are your chicken products halal?',
    answer: 'Please ask our staff in store or contact us for up-to-date information about our suppliers and halal certification.',
  },
]

const key = (q: string) => q.trim().toLowerCase().replace(/\s+/g, ' ')

/**
 * Rows to insert for the starter or legacy-import buttons: entries whose
 * question already exists are skipped, so existing FAQs are never overwritten
 * or duplicated. New rows go after the current last position.
 */
export function faqsToInsert(
  candidates: ReadonlyArray<Pick<MarketingFaq, 'question' | 'answer'>>,
  existing: ReadonlyArray<Pick<MarketingFaq, 'question' | 'sort_order'>>,
  publish: boolean,
): Array<Omit<MarketingFaq, 'id'>> {
  const seen = new Set(existing.map((f) => key(f.question)))
  let next = existing.reduce((max, f) => Math.max(max, f.sort_order), -1) + 1
  const out: Array<Omit<MarketingFaq, 'id'>> = []
  for (const c of candidates) {
    const k = key(c.question)
    if (!k || !c.answer.trim() || seen.has(k)) continue
    seen.add(k)
    out.push({ question: c.question.trim(), answer: c.answer.trim(), sort_order: next++, is_published: publish })
  }
  return out
}

/**
 * The FAQs the storefront shows. Once marketing_faqs holds any row it is the
 * only source (so unpublishing everything really empties the section); until
 * then the older faq list on marketing_settings keeps showing.
 */
export function resolvePublicFaqs(rows: MarketingFaq[] | null, legacy: FaqItem[]): FaqItem[] {
  if (!rows || rows.length === 0) return legacy
  return [...rows]
    .filter((r) => r.is_published && r.question.trim() && r.answer.trim())
    .sort((a, b) => a.sort_order - b.sort_order)
    .map((r) => ({ question: r.question.trim(), answer: r.answer.trim() }))
}
