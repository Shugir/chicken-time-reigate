/**
 * Server reads of marketing_faqs. Writes live in the admin routes.
 */
import { supabaseAdmin } from '@/lib/supabase-admin'
import type { FaqItem } from '@/lib/marketing-settings'
import { resolvePublicFaqs, type MarketingFaq } from './faqs'

export const FAQ_COLUMNS = 'id, question, answer, sort_order, is_published'

/** Every FAQ in admin order. Errors are reported, never replaced by an empty list. */
export async function listFaqs(): Promise<{ ok: true; data: MarketingFaq[] } | { ok: false; error: string }> {
  const { data, error } = await supabaseAdmin
    .from('marketing_faqs')
    .select(FAQ_COLUMNS)
    .order('sort_order')
    .order('created_at')
  if (error) return { ok: false, error: error.message }
  return { ok: true, data: (data ?? []) as MarketingFaq[] }
}

/**
 * The storefront FAQ list (Contact page, FAQPage schema, llms.txt). Never
 * throws: a failed read keeps showing the older faq list rather than 500ing.
 */
export async function getPublicFaqs(legacy: FaqItem[]): Promise<FaqItem[]> {
  try {
    const result = await listFaqs()
    return resolvePublicFaqs(result.ok ? result.data : null, legacy)
  } catch {
    return legacy
  }
}
